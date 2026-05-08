#![no_std]
use soroban_sdk::{
    contract, contractimpl, contracttype, symbol_short,
    token, Address, Env, Vec,
};

// ── Storage keys ────────────────────────────────────────────────────────────

#[contracttype]
pub enum DataKey {
    GroupCounter,
    Group(u32),
}

// ── Domain types ─────────────────────────────────────────────────────────────

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum GroupStatus {
    Active,
    Completed,
    Paused,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Member {
    pub address: Address,
    pub has_contributed: bool,
    pub has_received: bool,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Group {
    pub admin: Address,
    pub token: Address,
    pub members: Vec<Member>,
    pub contribution_amount: i128,
    pub cycle_duration_days: u32,
    pub current_cycle: u32,
    pub recipient_queue: Vec<Address>,
    pub total_cycles: u32,
    pub status: GroupStatus,
}

// ── Errors ───────────────────────────────────────────────────────────────────

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum ContractError {
    GroupNotFound,
    NotAMember,
    AlreadyContributed,
    NotAllContributed,
    GroupCompleted,
}

// ── Contract ─────────────────────────────────────────────────────────────────

#[contract]
pub struct RoscaContract;

#[contractimpl]
impl RoscaContract {
    /// Creates a new ROSCA group.
    ///
    /// # Parameters
    /// * `env`                 - The Soroban environment.
    /// * `admin`               - The address of the group administrator.
    /// * `token`               - The Stellar token contract address used for contributions.
    /// * `members`             - A list of member addresses.
    /// * `contribution_amount` - Amount each member must contribute per cycle (in token units).
    /// * `cycle_duration_days` - Duration of each cycle in days.
    ///
    /// # Returns
    /// * `u32` - The unique identifier of the newly created group.
    pub fn create_group(
        env: Env,
        admin: Address,
        token: Address,
        members: Vec<Address>,
        contribution_amount: i128,
        cycle_duration_days: u32,
    ) -> u32 {
        // Require the admin to authorise this call
        admin.require_auth();

        // Increment and persist the group counter in instance storage
        let group_id: u32 = env
            .storage()
            .instance()
            .get(&DataKey::GroupCounter)
            .unwrap_or(0u32)
            + 1;
        env.storage()
            .instance()
            .set(&DataKey::GroupCounter, &group_id);

        // Build the initial member list (no contributions yet)
        let mut member_structs: Vec<Member> = Vec::new(&env);
        for addr in members.iter() {
            member_structs.push_back(Member {
                address: addr.clone(),
                has_contributed: false,
                has_received: false,
            });
        }

        // Shuffle the recipient queue using the ledger timestamp as a seed.
        //
        // NOTE: True randomness is not available on-chain because every validator
        // must independently reproduce the same execution result.  A PRNG seeded
        // from `env.ledger().timestamp()` is deterministic across all validators
        // (they all see the same ledger) but is NOT cryptographically unpredictable
        // — a sophisticated admin could time their transaction to influence the
        // order.  For a production ROSCA you would use a commit-reveal scheme or
        // an oracle (e.g. Pyth Entropy) to obtain verifiable randomness.
        let mut queue: Vec<Address> = Vec::new(&env);
        for addr in members.iter() {
            queue.push_back(addr.clone());
        }
        let len = queue.len();
        if len > 1 {
            let seed = env.ledger().timestamp();
            for i in (1..len).rev() {
                // Simple LCG step to derive a swap index
                let j = ((seed.wrapping_mul(6364136223846793005)
                    .wrapping_add(1442695040888963407)
                    ^ (i as u64)) % (i as u64 + 1)) as u32;
                let a = queue.get(i).unwrap();
                let b = queue.get(j).unwrap();
                queue.set(i, b);
                queue.set(j, a);
            }
        }

        let total_cycles = len;

        let group = Group {
            admin: admin.clone(),
            token,
            members: member_structs,
            contribution_amount,
            cycle_duration_days,
            current_cycle: 1,
            recipient_queue: queue,
            total_cycles,
            status: GroupStatus::Active,
        };

        env.storage()
            .persistent()
            .set(&DataKey::Group(group_id), &group);

        // Emit GroupCreated event
        env.events().publish(
            (symbol_short!("GroupCrtd"), group_id),
            (admin, group_id),
        );

        group_id
    }

    /// Records a contribution from a member for the current cycle.
    ///
    /// # Parameters
    /// * `env`      - The Soroban environment.
    /// * `group_id` - The identifier of the group.
    /// * `member`   - The address of the contributing member.
    /// * `amount`   - The amount being contributed (must equal `contribution_amount`).
    pub fn contribute(env: Env, group_id: u32, member: Address, amount: i128) {
        member.require_auth();

        let mut group: Group = env
            .storage()
            .persistent()
            .get(&DataKey::Group(group_id))
            .unwrap_or_else(|| panic!("{:?}", ContractError::GroupNotFound));

        if group.status == GroupStatus::Completed {
            panic!("{:?}", ContractError::GroupCompleted);
        }

        // Find the member in the group
        let mut member_idx: Option<u32> = None;
        for (i, m) in group.members.iter().enumerate() {
            if m.address == member {
                member_idx = Some(i as u32);
                break;
            }
        }
        let idx = member_idx.unwrap_or_else(|| panic!("{:?}", ContractError::NotAMember));

        let m = group.members.get(idx).unwrap();
        if m.has_contributed {
            panic!("{:?}", ContractError::AlreadyContributed);
        }

        // Transfer tokens from member to this contract (acts as escrow)
        let token_client = token::Client::new(&env, &group.token);
        token_client.transfer(&member, &env.current_contract_address(), &amount);

        // Mark member as contributed
        let updated = Member {
            address: m.address.clone(),
            has_contributed: true,
            has_received: m.has_received,
        };
        group.members.set(idx, updated);

        // Emit ContributionReceived event
        env.events().publish(
            (symbol_short!("Contrib"), group_id),
            (member.clone(), group.current_cycle, amount),
        );

        // Check if all members have now contributed
        let all_contributed = group.members.iter().all(|m| m.has_contributed);
        if all_contributed {
            env.events().publish(
                (symbol_short!("AllCtrb"), group_id),
                (group_id, group.current_cycle),
            );
        }

        env.storage()
            .persistent()
            .set(&DataKey::Group(group_id), &group);
    }

    /// Triggers the payout for the current cycle to the scheduled recipient.
    ///
    /// # Parameters
    /// * `env`      - The Soroban environment.
    /// * `group_id` - The identifier of the group.
    pub fn trigger_payout(env: Env, group_id: u32) {
        let mut group: Group = env
            .storage()
            .persistent()
            .get(&DataKey::Group(group_id))
            .unwrap_or_else(|| panic!("{:?}", ContractError::GroupNotFound));

        if group.status == GroupStatus::Completed {
            panic!("{:?}", ContractError::GroupCompleted);
        }

        // All members must have contributed before a payout can be triggered
        let all_contributed = group.members.iter().all(|m| m.has_contributed);
        if !all_contributed {
            panic!("{:?}", ContractError::NotAllContributed);
        }

        // The recipient for this cycle is the first address in the queue
        let recipient = group
            .recipient_queue
            .get(0)
            .unwrap_or_else(|| panic!("{:?}", ContractError::GroupCompleted));

        // Total pot = contribution_amount × number of members
        let pot: i128 = group.contribution_amount * (group.members.len() as i128);

        // Transfer the full pot to the recipient
        let token_client = token::Client::new(&env, &group.token);
        token_client.transfer(&env.current_contract_address(), &recipient, &pot);

        // Emit PayoutSent event
        env.events().publish(
            (symbol_short!("Payout"), group_id),
            (recipient.clone(), group.current_cycle, pot),
        );

        // Mark recipient as having received
        for i in 0..group.members.len() {
            let m = group.members.get(i).unwrap();
            if m.address == recipient {
                group.members.set(
                    i,
                    Member {
                        address: m.address.clone(),
                        has_contributed: m.has_contributed,
                        has_received: true,
                    },
                );
                break;
            }
        }

        // Remove the recipient from the front of the queue
        let mut new_queue: Vec<Address> = Vec::new(&env);
        for i in 1..group.recipient_queue.len() {
            new_queue.push_back(group.recipient_queue.get(i).unwrap());
        }
        group.recipient_queue = new_queue;

        // Reset contribution flags for the next cycle
        let mut reset_members: Vec<Member> = Vec::new(&env);
        for m in group.members.iter() {
            reset_members.push_back(Member {
                address: m.address.clone(),
                has_contributed: false,
                has_received: m.has_received,
            });
        }
        group.members = reset_members;

        // Advance cycle counter
        group.current_cycle += 1;

        // If all cycles are complete, mark the group as Completed
        if group.current_cycle > group.total_cycles {
            group.status = GroupStatus::Completed;
        }

        env.storage()
            .persistent()
            .set(&DataKey::Group(group_id), &group);
    }

    /// Returns the address of the member scheduled to receive the payout this cycle.
    ///
    /// # Parameters
    /// * `env`      - The Soroban environment.
    /// * `group_id` - The identifier of the group.
    ///
    /// # Returns
    /// * `Address` - The current recipient's address.
    pub fn get_current_recipient(env: Env, group_id: u32) -> Address {
        let group: Group = env
            .storage()
            .persistent()
            .get(&DataKey::Group(group_id))
            .unwrap_or_else(|| panic!("{:?}", ContractError::GroupNotFound));

        group
            .recipient_queue
            .get(0)
            .unwrap_or_else(|| panic!("{:?}", ContractError::GroupCompleted))
    }

    /// Returns the full state of a ROSCA group.
    ///
    /// # Parameters
    /// * `env`      - The Soroban environment.
    /// * `group_id` - The identifier of the group.
    ///
    /// # Returns
    /// * `Group` - The complete group state.
    pub fn get_group_status(env: Env, group_id: u32) -> Group {
        env.storage()
            .persistent()
            .get(&DataKey::Group(group_id))
            .unwrap_or_else(|| panic!("{:?}", ContractError::GroupNotFound))
    }
}
