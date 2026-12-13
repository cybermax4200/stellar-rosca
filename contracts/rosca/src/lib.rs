#![no_std]
use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, symbol_short, token, Address, Env, Vec,
};

// ── Storage TTL Constants ────────────────────────────────────────────────────

const INSTANCE_LIFETIME_THRESHOLD: u32 = 17_280; // ~1 day
const INSTANCE_BUMP_AMOUNT: u32 = 518_400; // ~30 days
const PERSISTENT_LIFETIME_THRESHOLD: u32 = 17_280; // ~1 day
const PERSISTENT_BUMP_AMOUNT: u32 = 518_400; // ~30 days

// ── Bounds Constants ─────────────────────────────────────────────────────────

const MAX_MEMBERS: u32 = 50;
const MAX_CYCLE_DURATION_DAYS: u32 = 365;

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
    pub cycle_started_at: u64,
}

// ── Errors ───────────────────────────────────────────────────────────────────

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum ContractError {
    GroupNotFound = 1,
    NotAMember = 2,
    AlreadyContributed = 3,
    NotAllContributed = 4,
    GroupCompleted = 5,
    InvalidAmount = 6,
    InvalidMembers = 7,
    DuplicateMember = 8,
    InvalidCycleDuration = 9,
    GroupPaused = 10,
    CycleDeadlineNotPassed = 11,
    NotPaused = 12,
}

// ── Helpers ──────────────────────────────────────────────────────────────────

fn load_group(env: &Env, group_id: u32) -> Result<Group, ContractError> {
    let key = DataKey::Group(group_id);
    let group: Group = env
        .storage()
        .persistent()
        .get(&key)
        .ok_or(ContractError::GroupNotFound)?;
    env.storage().persistent().extend_ttl(
        &key,
        PERSISTENT_LIFETIME_THRESHOLD,
        PERSISTENT_BUMP_AMOUNT,
    );
    Ok(group)
}

fn save_group(env: &Env, group_id: u32, group: &Group) {
    let key = DataKey::Group(group_id);
    env.storage().persistent().set(&key, group);
    env.storage().persistent().extend_ttl(
        &key,
        PERSISTENT_LIFETIME_THRESHOLD,
        PERSISTENT_BUMP_AMOUNT,
    );
}

fn extend_instance_ttl(env: &Env) {
    env.storage()
        .instance()
        .extend_ttl(INSTANCE_LIFETIME_THRESHOLD, INSTANCE_BUMP_AMOUNT);
}

fn compute_cycle_deadline(group: &Group) -> u64 {
    group
        .cycle_started_at
        .saturating_add((group.cycle_duration_days as u64).saturating_mul(86_400))
}

// ── Contract ─────────────────────────────────────────────────────────────────

#[contract]
pub struct RoscaContract;

#[contractimpl]
impl RoscaContract {
    /// Creates a new ROSCA group.
    pub fn create_group(
        env: Env,
        admin: Address,
        token: Address,
        members: Vec<Address>,
        contribution_amount: i128,
        cycle_duration_days: u32,
    ) -> Result<u32, ContractError> {
        admin.require_auth();

        if members.len() < 2 || members.len() > MAX_MEMBERS {
            return Err(ContractError::InvalidMembers);
        }
        if contribution_amount <= 0 {
            return Err(ContractError::InvalidAmount);
        }
        if cycle_duration_days == 0 || cycle_duration_days > MAX_CYCLE_DURATION_DAYS {
            return Err(ContractError::InvalidCycleDuration);
        }

        // Ensure no duplicate member addresses
        for i in 0..members.len() {
            let addr_i = members.get(i).unwrap();
            for j in (i + 1)..members.len() {
                if addr_i == members.get(j).unwrap() {
                    return Err(ContractError::DuplicateMember);
                }
            }
        }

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
        extend_instance_ttl(&env);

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
        // Note: Deterministic across validators; production deployments should
        // use a verifiable randomness oracle or commit-reveal scheme.
        let mut queue: Vec<Address> = Vec::new(&env);
        for addr in members.iter() {
            queue.push_back(addr.clone());
        }
        let len = queue.len();
        if len > 1 {
            let mut seed = env.ledger().timestamp();
            for i in (1..len).rev() {
                seed = seed
                    .wrapping_mul(6364136223846793005)
                    .wrapping_add(1442695040888963407);
                let j = ((seed ^ (i as u64)) % (i as u64 + 1)) as u32;
                let a = queue.get(i).unwrap();
                let b = queue.get(j).unwrap();
                queue.set(i, b);
                queue.set(j, a);
            }
        }

        let total_cycles = len;
        let now = env.ledger().timestamp();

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
            cycle_started_at: now,
        };

        save_group(&env, group_id, &group);

        env.events().publish(
            (symbol_short!("GroupCrtd"), group_id),
            (admin, group_id),
        );

        Ok(group_id)
    }

    /// Records a contribution from a member for the current cycle.
    pub fn contribute(
        env: Env,
        group_id: u32,
        member: Address,
        amount: i128,
    ) -> Result<(), ContractError> {
        member.require_auth();

        let mut group = load_group(&env, group_id)?;

        if group.status == GroupStatus::Completed {
            return Err(ContractError::GroupCompleted);
        }
        if group.status == GroupStatus::Paused {
            return Err(ContractError::GroupPaused);
        }
        if amount != group.contribution_amount {
            return Err(ContractError::InvalidAmount);
        }

        let mut member_idx: Option<u32> = None;
        for (i, m) in group.members.iter().enumerate() {
            if m.address == member {
                member_idx = Some(i as u32);
                break;
            }
        }
        let idx = member_idx.ok_or(ContractError::NotAMember)?;

        let m = group.members.get(idx).unwrap();
        if m.has_contributed {
            return Err(ContractError::AlreadyContributed);
        }

        // Transfer tokens from member to this contract (acts as escrow)
        let token_client = token::Client::new(&env, &group.token);
        token_client.transfer(&member, &env.current_contract_address(), &amount);

        // Mark member as contributed
        group.members.set(
            idx,
            Member {
                address: m.address.clone(),
                has_contributed: true,
                has_received: m.has_received,
            },
        );

        env.events().publish(
            (symbol_short!("Contrib"), group_id),
            (member.clone(), group.current_cycle, amount),
        );

        let all_contributed = group.members.iter().all(|m| m.has_contributed);
        if all_contributed {
            env.events().publish(
                (symbol_short!("AllCtrb"), group_id),
                (group_id, group.current_cycle),
            );
        }

        save_group(&env, group_id, &group);
        Ok(())
    }

    /// Triggers the payout for the current cycle to the scheduled recipient.
    pub fn trigger_payout(env: Env, group_id: u32) -> Result<(), ContractError> {
        let mut group = load_group(&env, group_id)?;

        if group.status == GroupStatus::Completed {
            return Err(ContractError::GroupCompleted);
        }
        if group.status == GroupStatus::Paused {
            return Err(ContractError::GroupPaused);
        }

        let all_contributed = group.members.iter().all(|m| m.has_contributed);
        if !all_contributed {
            return Err(ContractError::NotAllContributed);
        }

        let recipient = group
            .recipient_queue
            .get(0)
            .ok_or(ContractError::GroupCompleted)?;

        let pot: i128 = group
            .contribution_amount
            .checked_mul(group.members.len() as i128)
            .ok_or(ContractError::InvalidAmount)?;

        let token_client = token::Client::new(&env, &group.token);
        token_client.transfer(&env.current_contract_address(), &recipient, &pot);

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

        group.current_cycle += 1;
        group.cycle_started_at = env.ledger().timestamp();

        if group.current_cycle > group.total_cycles {
            group.status = GroupStatus::Completed;
        }

        save_group(&env, group_id, &group);
        Ok(())
    }

    /// Pauses an active group (admin only).
    pub fn pause_group(env: Env, group_id: u32) -> Result<(), ContractError> {
        let mut group = load_group(&env, group_id)?;
        group.admin.require_auth();

        if group.status == GroupStatus::Completed {
            return Err(ContractError::GroupCompleted);
        }
        if group.status == GroupStatus::Paused {
            return Err(ContractError::GroupPaused);
        }

        group.status = GroupStatus::Paused;
        save_group(&env, group_id, &group);

        env.events()
            .publish((symbol_short!("Paused"), group_id), group_id);

        Ok(())
    }

    /// Unpauses a paused group (admin only) and resets the cycle timer.
    pub fn unpause_group(env: Env, group_id: u32) -> Result<(), ContractError> {
        let mut group = load_group(&env, group_id)?;
        group.admin.require_auth();

        if group.status != GroupStatus::Paused {
            return Err(ContractError::NotPaused);
        }

        group.status = GroupStatus::Active;
        group.cycle_started_at = env.ledger().timestamp();
        save_group(&env, group_id, &group);

        env.events()
            .publish((symbol_short!("Unpaused"), group_id), group_id);

        Ok(())
    }

    /// Refunds all contributions made in the current cycle once the cycle deadline has passed.
    pub fn refund_cycle(env: Env, group_id: u32) -> Result<(), ContractError> {
        let mut group = load_group(&env, group_id)?;
        group.admin.require_auth();

        if group.status == GroupStatus::Completed {
            return Err(ContractError::GroupCompleted);
        }

        let deadline = compute_cycle_deadline(&group);
        if env.ledger().timestamp() < deadline {
            return Err(ContractError::CycleDeadlineNotPassed);
        }

        let token_client = token::Client::new(&env, &group.token);
        let contract_addr = env.current_contract_address();

        let mut reset_members: Vec<Member> = Vec::new(&env);
        for m in group.members.iter() {
            if m.has_contributed {
                token_client.transfer(&contract_addr, &m.address, &group.contribution_amount);
            }
            reset_members.push_back(Member {
                address: m.address.clone(),
                has_contributed: false,
                has_received: m.has_received,
            });
        }
        group.members = reset_members;
        group.cycle_started_at = env.ledger().timestamp();

        save_group(&env, group_id, &group);

        env.events().publish(
            (symbol_short!("Refunded"), group_id),
            (group_id, group.current_cycle),
        );

        Ok(())
    }

    /// Returns the address of the member scheduled to receive the payout this cycle.
    pub fn get_current_recipient(env: Env, group_id: u32) -> Result<Address, ContractError> {
        let group = load_group(&env, group_id)?;
        group
            .recipient_queue
            .get(0)
            .ok_or(ContractError::GroupCompleted)
    }

    /// Returns the full state of a ROSCA group.
    pub fn get_group_status(env: Env, group_id: u32) -> Result<Group, ContractError> {
        load_group(&env, group_id)
    }

    /// Returns the total number of groups created.
    pub fn list_group_count(env: Env) -> u32 {
        extend_instance_ttl(&env);
        env.storage()
            .instance()
            .get(&DataKey::GroupCounter)
            .unwrap_or(0u32)
    }

    /// Returns the unix timestamp (seconds) when the current cycle's deadline expires.
    pub fn get_cycle_deadline(env: Env, group_id: u32) -> Result<u64, ContractError> {
        let group = load_group(&env, group_id)?;
        Ok(compute_cycle_deadline(&group))
    }

    /// Returns true if the group is not completed and the current cycle deadline has passed.
    pub fn is_cycle_overdue(env: Env, group_id: u32) -> Result<bool, ContractError> {
        let group = load_group(&env, group_id)?;
        Ok(group.status != GroupStatus::Completed
            && env.ledger().timestamp() >= compute_cycle_deadline(&group))
    }
}

// ── Tests ────────────────────────────────────────────────────────────────────

#[cfg(test)]
mod test {
    use super::*;
    use soroban_sdk::testutils::{Address as _, Ledger};
    use soroban_sdk::token::{Client as TokenClient, StellarAssetClient};

    fn setup_env() -> (Env, Address, Address, RoscaContractClient<'static>) {
        let env = Env::default();
        env.mock_all_auths();
        let contract_id = env.register_contract(None, RoscaContract);
        let client = RoscaContractClient::new(&env, &contract_id);

        let token_admin = Address::generate(&env);
        let token_id = env.register_stellar_asset_contract(token_admin.clone());
        let admin = Address::generate(&env);

        (env, token_id, admin, client)
    }

    fn mint_tokens(env: &Env, token_id: &Address, to: &Address, amount: i128) {
        StellarAssetClient::new(env, token_id).mint(to, &amount);
    }

    #[test]
    fn test_create_group_validation() {
        let (env, token_id, admin, client) = setup_env();
        let m1 = Address::generate(&env);
        let m2 = Address::generate(&env);

        // Fewer than 2 members
        let mut one_member = Vec::new(&env);
        one_member.push_back(m1.clone());
        assert_eq!(
            client.try_create_group(&admin, &token_id, &one_member, &100, &7),
            Err(Ok(ContractError::InvalidMembers))
        );

        // Duplicate members
        let mut dup_members = Vec::new(&env);
        dup_members.push_back(m1.clone());
        dup_members.push_back(m1.clone());
        assert_eq!(
            client.try_create_group(&admin, &token_id, &dup_members, &100, &7),
            Err(Ok(ContractError::DuplicateMember))
        );

        // Invalid amount
        let mut valid_members = Vec::new(&env);
        valid_members.push_back(m1.clone());
        valid_members.push_back(m2.clone());
        assert_eq!(
            client.try_create_group(&admin, &token_id, &valid_members, &0, &7),
            Err(Ok(ContractError::InvalidAmount))
        );

        // Invalid cycle duration
        assert_eq!(
            client.try_create_group(&admin, &token_id, &valid_members, &100, &0),
            Err(Ok(ContractError::InvalidCycleDuration))
        );

        // Happy path
        let group_id = client.create_group(&admin, &token_id, &valid_members, &100, &7);
        assert_eq!(group_id, 1);
        assert_eq!(client.list_group_count(), 1);
        let status = client.get_group_status(&group_id);
        assert_eq!(status.status, GroupStatus::Active);
        assert_eq!(status.total_cycles, 2);
        assert_eq!(status.current_cycle, 1);
    }

    #[test]
    fn test_contribute_validation() {
        let (env, token_id, admin, client) = setup_env();
        let m1 = Address::generate(&env);
        let m2 = Address::generate(&env);
        let outsider = Address::generate(&env);

        mint_tokens(&env, &token_id, &m1, 1000);
        mint_tokens(&env, &token_id, &outsider, 1000);

        let mut members = Vec::new(&env);
        members.push_back(m1.clone());
        members.push_back(m2.clone());

        let group_id = client.create_group(&admin, &token_id, &members, &100, &7);

        // Wrong amount (0 or != 100)
        assert_eq!(
            client.try_contribute(&group_id, &m1, &0),
            Err(Ok(ContractError::InvalidAmount))
        );
        assert_eq!(
            client.try_contribute(&group_id, &m1, &50),
            Err(Ok(ContractError::InvalidAmount))
        );

        // Outsider
        assert_eq!(
            client.try_contribute(&group_id, &outsider, &100),
            Err(Ok(ContractError::NotAMember))
        );

        // Valid contribution
        client.contribute(&group_id, &m1, &100);

        // Duplicate contribution
        assert_eq!(
            client.try_contribute(&group_id, &m1, &100),
            Err(Ok(ContractError::AlreadyContributed))
        );
    }

    #[test]
    fn test_full_rosca_lifecycle() {
        let (env, token_id, admin, client) = setup_env();
        let m1 = Address::generate(&env);
        let m2 = Address::generate(&env);
        let m3 = Address::generate(&env);

        mint_tokens(&env, &token_id, &m1, 500);
        mint_tokens(&env, &token_id, &m2, 500);
        mint_tokens(&env, &token_id, &m3, 500);

        let mut members = Vec::new(&env);
        members.push_back(m1.clone());
        members.push_back(m2.clone());
        members.push_back(m3.clone());

        let group_id = client.create_group(&admin, &token_id, &members, &100, &7);
        let token_client = TokenClient::new(&env, &token_id);

        for cycle in 1..=3 {
            let recipient = client.get_current_recipient(&group_id);

            client.contribute(&group_id, &m1, &100);
            // Payout before everyone contributed must fail
            assert_eq!(
                client.try_trigger_payout(&group_id),
                Err(Ok(ContractError::NotAllContributed))
            );

            client.contribute(&group_id, &m2, &100);
            client.contribute(&group_id, &m3, &100);

            let before_bal = token_client.balance(&recipient);
            client.trigger_payout(&group_id);
            let after_bal = token_client.balance(&recipient);
            assert_eq!(after_bal - before_bal, 300);

            let status = client.get_group_status(&group_id);
            if cycle < 3 {
                assert_eq!(status.status, GroupStatus::Active);
                assert_eq!(status.current_cycle, cycle + 1);
            } else {
                assert_eq!(status.status, GroupStatus::Completed);
            }
        }

        // Every member contributed 300 total and received 300 once -> net 500 each
        assert_eq!(token_client.balance(&m1), 500);
        assert_eq!(token_client.balance(&m2), 500);
        assert_eq!(token_client.balance(&m3), 500);
    }

    #[test]
    fn test_pause_and_unpause() {
        let (env, token_id, admin, client) = setup_env();
        let m1 = Address::generate(&env);
        let m2 = Address::generate(&env);
        mint_tokens(&env, &token_id, &m1, 500);

        let mut members = Vec::new(&env);
        members.push_back(m1.clone());
        members.push_back(m2.clone());

        let group_id = client.create_group(&admin, &token_id, &members, &100, &7);

        client.pause_group(&group_id);
        assert_eq!(
            client.get_group_status(&group_id).status,
            GroupStatus::Paused
        );
        assert_eq!(
            client.try_contribute(&group_id, &m1, &100),
            Err(Ok(ContractError::GroupPaused))
        );
        assert_eq!(
            client.try_trigger_payout(&group_id),
            Err(Ok(ContractError::GroupPaused))
        );

        client.unpause_group(&group_id);
        assert_eq!(
            client.get_group_status(&group_id).status,
            GroupStatus::Active
        );
        client.contribute(&group_id, &m1, &100);
    }

    #[test]
    fn test_refund_cycle_after_deadline() {
        let (env, token_id, admin, client) = setup_env();
        let m1 = Address::generate(&env);
        let m2 = Address::generate(&env);
        mint_tokens(&env, &token_id, &m1, 500);
        mint_tokens(&env, &token_id, &m2, 500);

        let mut members = Vec::new(&env);
        members.push_back(m1.clone());
        members.push_back(m2.clone());

        env.ledger().with_mut(|li| {
            li.timestamp = 1_000_000;
        });

        let group_id = client.create_group(&admin, &token_id, &members, &100, &7);
        client.contribute(&group_id, &m1, &100);

        let token_client = TokenClient::new(&env, &token_id);
        assert_eq!(token_client.balance(&m1), 400);

        // Before deadline: must fail
        assert_eq!(
            client.try_refund_cycle(&group_id),
            Err(Ok(ContractError::CycleDeadlineNotPassed))
        );

        // Advance past 7 days (7 * 86_400 = 604_800)
        env.ledger().with_mut(|li| {
            li.timestamp = 1_000_000 + 604_800;
        });

        client.refund_cycle(&group_id);
        assert_eq!(token_client.balance(&m1), 500);

        let status = client.get_group_status(&group_id);
        assert_eq!(status.current_cycle, 1);
        assert!(!status.members.get(0).unwrap().has_contributed);
    }

    #[test]
    fn test_bounds_validation() {
        let (env, token_id, admin, client) = setup_env();
        let m1 = Address::generate(&env);
        let m2 = Address::generate(&env);

        let mut valid_members = Vec::new(&env);
        valid_members.push_back(m1.clone());
        valid_members.push_back(m2.clone());

        // Negative contribution amount
        assert_eq!(
            client.try_create_group(&admin, &token_id, &valid_members, &-10, &7),
            Err(Ok(ContractError::InvalidAmount))
        );

        // Cycle duration above MAX_CYCLE_DURATION_DAYS (365)
        assert_eq!(
            client.try_create_group(&admin, &token_id, &valid_members, &100, &366),
            Err(Ok(ContractError::InvalidCycleDuration))
        );

        // Members above MAX_MEMBERS (50)
        let mut too_many = Vec::new(&env);
        for _ in 0..=MAX_MEMBERS {
            too_many.push_back(Address::generate(&env));
        }
        assert_eq!(
            client.try_create_group(&admin, &token_id, &too_many, &100, &7),
            Err(Ok(ContractError::InvalidMembers))
        );
    }

    #[test]
    fn test_cycle_deadline_and_overdue_views() {
        let (env, token_id, admin, client) = setup_env();
        let m1 = Address::generate(&env);
        let m2 = Address::generate(&env);
        mint_tokens(&env, &token_id, &m1, 500);
        mint_tokens(&env, &token_id, &m2, 500);

        let mut members = Vec::new(&env);
        members.push_back(m1.clone());
        members.push_back(m2.clone());

        env.ledger().with_mut(|li| {
            li.timestamp = 1_000_000;
        });

        let group_id = client.create_group(&admin, &token_id, &members, &100, &7);
        let expected_deadline = 1_000_000 + 7 * 86_400;
        assert_eq!(client.get_cycle_deadline(&group_id), expected_deadline);
        assert!(!client.is_cycle_overdue(&group_id));

        // Advance to exact deadline -> overdue
        env.ledger().with_mut(|li| {
            li.timestamp = expected_deadline;
        });
        assert!(client.is_cycle_overdue(&group_id));

        // Complete all 2 cycles -> overdue must be false for completed groups
        for _ in 1..=2 {
            client.contribute(&group_id, &m1, &100);
            client.contribute(&group_id, &m2, &100);
            client.trigger_payout(&group_id);
        }
        assert_eq!(
            client.get_group_status(&group_id).status,
            GroupStatus::Completed
        );
        assert!(!client.is_cycle_overdue(&group_id));
    }

    #[test]
    fn test_state_transition_edge_cases() {
        let (env, token_id, admin, client) = setup_env();
        let m1 = Address::generate(&env);
        let m2 = Address::generate(&env);
        mint_tokens(&env, &token_id, &m1, 500);
        mint_tokens(&env, &token_id, &m2, 500);

        // GroupNotFound checks
        assert_eq!(
            client.try_get_group_status(&999),
            Err(Ok(ContractError::GroupNotFound))
        );
        assert_eq!(
            client.try_pause_group(&999),
            Err(Ok(ContractError::GroupNotFound))
        );
        assert_eq!(
            client.try_refund_cycle(&999),
            Err(Ok(ContractError::GroupNotFound))
        );
        assert_eq!(
            client.try_get_cycle_deadline(&999),
            Err(Ok(ContractError::GroupNotFound))
        );

        let mut members = Vec::new(&env);
        members.push_back(m1.clone());
        members.push_back(m2.clone());

        env.ledger().with_mut(|li| {
            li.timestamp = 2_000_000;
        });
        let group_id = client.create_group(&admin, &token_id, &members, &100, &7);

        // Unpause while active -> NotPaused
        assert_eq!(
            client.try_unpause_group(&group_id),
            Err(Ok(ContractError::NotPaused))
        );

        // Contribute, pause, double-pause -> GroupPaused, refund while paused after deadline -> ok
        client.contribute(&group_id, &m1, &100);
        client.pause_group(&group_id);
        assert_eq!(
            client.try_pause_group(&group_id),
            Err(Ok(ContractError::GroupPaused))
        );

        env.ledger().with_mut(|li| {
            li.timestamp = 2_000_000 + 7 * 86_400;
        });
        client.refund_cycle(&group_id);
        let token_client = TokenClient::new(&env, &token_id);
        assert_eq!(token_client.balance(&m1), 500);

        // Unpause and complete all cycles
        client.unpause_group(&group_id);
        for _ in 1..=2 {
            client.contribute(&group_id, &m1, &100);
            client.contribute(&group_id, &m2, &100);
            client.trigger_payout(&group_id);
        }

        // Operations on Completed group must return GroupCompleted
        assert_eq!(
            client.try_contribute(&group_id, &m1, &100),
            Err(Ok(ContractError::GroupCompleted))
        );
        assert_eq!(
            client.try_trigger_payout(&group_id),
            Err(Ok(ContractError::GroupCompleted))
        );
        assert_eq!(
            client.try_pause_group(&group_id),
            Err(Ok(ContractError::GroupCompleted))
        );
        assert_eq!(
            client.try_refund_cycle(&group_id),
            Err(Ok(ContractError::GroupCompleted))
        );
    }
}
