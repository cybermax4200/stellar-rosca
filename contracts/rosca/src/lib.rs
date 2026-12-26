#![no_std]
use soroban_sdk::{
    contract, contractclient, contracterror, contractimpl, contracttype, symbol_short, token,
    Address, Bytes, Env, Vec,
};

// ── Storage TTL Constants ────────────────────────────────────────────────────

const INSTANCE_LIFETIME_THRESHOLD: u32 = 17_280; // ~1 day
const INSTANCE_BUMP_AMOUNT: u32 = 518_400; // ~30 days
const PERSISTENT_LIFETIME_THRESHOLD: u32 = 17_280; // ~1 day
const PERSISTENT_BUMP_AMOUNT: u32 = 518_400; // ~30 days

// ── Bounds Constants ─────────────────────────────────────────────────────────

const MAX_MEMBERS: u32 = 50;
const MAX_CYCLE_DURATION_DAYS: u32 = 365;
const MAX_KEEPER_FEE_BPS: u32 = 500; // 5.00% max keeper fee
const BPS_DENOMINATOR: i128 = 10_000;

// ── External Ecosystem Interfaces ────────────────────────────────────────────

/// Standard yield-vault interface compatible with Blend v2.1 / Soroban yield adapters.
#[contractclient(name = "YieldVaultClient")]
pub trait YieldVault {
    fn deposit(env: Env, from: Address, amount: i128);
    fn withdraw(env: Env, to: Address, amount: i128);
    fn balance(env: Env, account: Address) -> i128;
}

/// Oracle price record compatible with Reflector / Pyth / RedStone Soroban adapters.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PriceData {
    pub price: i128,
    pub timestamp: u64,
}

/// Standard Soroban price oracle interface.
#[contractclient(name = "PriceOracleClient")]
pub trait PriceOracle {
    fn lastprice(env: Env, asset: Address) -> Option<PriceData>;
}

// ── Storage keys ────────────────────────────────────────────────────────────

#[contracttype]
pub enum DataKey {
    GroupCounter,
    Group(u32),
    YieldVault(u32),
    Oracle(u32),
    Reputation(Address),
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
pub struct MemberReputation {
    pub completed_cycles: u32,
    pub defaults: u32,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Member {
    pub address: Address,
    pub has_contributed: bool,
    pub has_received: bool,
    pub collateral_deposited: i128,
    pub collateral_slashed: i128,
    pub collateral_withdrawn: bool,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Group {
    pub admin: Address,
    pub token: Address,
    pub members: Vec<Member>,
    pub contribution_amount: i128,
    pub collateral_amount: i128,
    pub cycle_duration_days: u32,
    pub current_cycle: u32,
    pub recipient_queue: Vec<Address>,
    pub total_cycles: u32,
    pub status: GroupStatus,
    pub cycle_started_at: u64,
    pub keeper_fee_bps: u32,
    pub total_vault_principal: i128,
    pub oracle_max_staleness: u64,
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
    InsufficientCollateral = 13,
    CollateralAlreadyDeposited = 14,
    CollateralAlreadyWithdrawn = 15,
    GroupNotCompleted = 16,
    InvalidKeeperFee = 17,
    NotAuthorized = 18,
    OracleNotConfigured = 19,
    OracleUnavailable = 20,
    OracleStale = 21,
    CollateralSufficientForSlash = 22,
    InvalidOraclePrice = 23,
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

fn find_member_index(group: &Group, addr: &Address) -> Result<u32, ContractError> {
    for (i, m) in group.members.iter().enumerate() {
        if &m.address == addr {
            return Ok(i as u32);
        }
    }
    Err(ContractError::NotAMember)
}

fn is_member_or_admin(group: &Group, caller: &Address) -> bool {
    if caller == &group.admin {
        return true;
    }
    group.members.iter().any(|m| &m.address == caller)
}

fn verify_oracle_if_configured(
    env: &Env,
    group_id: u32,
    group: &Group,
) -> Result<(), ContractError> {
    if let Some(oracle_addr) = load_optional_addr(env, &DataKey::Oracle(group_id)) {
        let oracle = PriceOracleClient::new(env, &oracle_addr);
        let price_data = oracle
            .lastprice(&group.token)
            .ok_or(ContractError::OracleUnavailable)?;
        if price_data.price <= 0 {
            return Err(ContractError::InvalidOraclePrice);
        }
        if group.oracle_max_staleness > 0 {
            let now = env.ledger().timestamp();
            if now.saturating_sub(price_data.timestamp) > group.oracle_max_staleness {
                return Err(ContractError::OracleStale);
            }
        }
    }
    Ok(())
}

fn load_optional_addr(env: &Env, key: &DataKey) -> Option<Address> {
    let addr: Option<Address> = env.storage().persistent().get(key);
    if addr.is_some() {
        env.storage().persistent().extend_ttl(
            key,
            PERSISTENT_LIFETIME_THRESHOLD,
            PERSISTENT_BUMP_AMOUNT,
        );
    }
    addr
}

fn save_optional_addr(env: &Env, key: &DataKey, addr: &Option<Address>) {
    if let Some(a) = addr {
        env.storage().persistent().set(key, a);
        env.storage().persistent().extend_ttl(
            key,
            PERSISTENT_LIFETIME_THRESHOLD,
            PERSISTENT_BUMP_AMOUNT,
        );
    }
}

fn record_reputation_delta(env: &Env, member: &Address, completed_delta: u32, default_delta: u32) {
    let key = DataKey::Reputation(member.clone());
    let mut rep: MemberReputation = env
        .storage()
        .persistent()
        .get(&key)
        .unwrap_or(MemberReputation {
            completed_cycles: 0,
            defaults: 0,
        });
    rep.completed_cycles = rep.completed_cycles.saturating_add(completed_delta);
    rep.defaults = rep.defaults.saturating_add(default_delta);
    env.storage().persistent().set(&key, &rep);
    env.storage().persistent().extend_ttl(
        &key,
        PERSISTENT_LIFETIME_THRESHOLD,
        PERSISTENT_BUMP_AMOUNT,
    );
}

fn withdraw_from_vault_or_escrow(
    env: &Env,
    group_id: u32,
    group: &mut Group,
    to: &Address,
    amount: i128,
) {
    if amount <= 0 {
        return;
    }
    if let Some(vault_addr) = load_optional_addr(env, &DataKey::YieldVault(group_id)) {
        let vault = YieldVaultClient::new(env, &vault_addr);
        vault.withdraw(to, &amount);
        if group.total_vault_principal >= amount {
            group.total_vault_principal -= amount;
        } else {
            group.total_vault_principal = 0;
        }
    } else {
        let token_client = token::Client::new(env, &group.token);
        token_client.transfer(&env.current_contract_address(), to, &amount);
    }
}

// ── Contract ─────────────────────────────────────────────────────────────────

#[contract]
pub struct RoscaContract;

#[contractimpl]
impl RoscaContract {
    /// Creates a new ROSCA group with optional collateral protection, Blend/yield vault,
    /// Reflector/Pyth price oracle, and permissionless keeper fee incentives.
    #[allow(clippy::too_many_arguments)]
    pub fn create_group(
        env: Env,
        admin: Address,
        token: Address,
        members: Vec<Address>,
        contribution_amount: i128,
        cycle_duration_days: u32,
        collateral_amount: i128,
        keeper_fee_bps: u32,
        yield_vault: Option<Address>,
        oracle: Option<Address>,
        oracle_max_staleness: u64,
    ) -> Result<u32, ContractError> {
        admin.require_auth();

        if members.len() < 2 || members.len() > MAX_MEMBERS {
            return Err(ContractError::InvalidMembers);
        }
        if contribution_amount <= 0 || collateral_amount < 0 {
            return Err(ContractError::InvalidAmount);
        }
        if cycle_duration_days == 0 || cycle_duration_days > MAX_CYCLE_DURATION_DAYS {
            return Err(ContractError::InvalidCycleDuration);
        }
        if keeper_fee_bps > MAX_KEEPER_FEE_BPS {
            return Err(ContractError::InvalidKeeperFee);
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

        // Build the initial member list
        let mut member_structs: Vec<Member> = Vec::new(&env);
        for addr in members.iter() {
            member_structs.push_back(Member {
                address: addr.clone(),
                has_contributed: false,
                has_received: false,
                collateral_deposited: 0,
                collateral_slashed: 0,
                collateral_withdrawn: false,
            });
        }

        // Shuffle recipient queue using SHA-256 over ledger timestamp, sequence, and group_id.
        let mut queue: Vec<Address> = Vec::new(&env);
        for addr in members.iter() {
            queue.push_back(addr.clone());
        }
        let len = queue.len();
        if len > 1 {
            let mut entropy = Bytes::new(&env);
            entropy.append(&Bytes::from_slice(&env, &group_id.to_be_bytes()));
            entropy.append(&Bytes::from_slice(&env, &env.ledger().timestamp().to_be_bytes()));
            entropy.append(&Bytes::from_slice(&env, &env.ledger().sequence().to_be_bytes()));
            let digest = env.crypto().sha256(&entropy);
            let hash_bytes = digest.to_array();
            let mut seed = u64::from_be_bytes([
                hash_bytes[0],
                hash_bytes[1],
                hash_bytes[2],
                hash_bytes[3],
                hash_bytes[4],
                hash_bytes[5],
                hash_bytes[6],
                hash_bytes[7],
            ]);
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
            collateral_amount,
            cycle_duration_days,
            current_cycle: 1,
            recipient_queue: queue,
            total_cycles,
            status: GroupStatus::Active,
            cycle_started_at: now,
            keeper_fee_bps,
            total_vault_principal: 0,
            oracle_max_staleness,
        };

        save_group(&env, group_id, &group);
        save_optional_addr(&env, &DataKey::YieldVault(group_id), &yield_vault);
        save_optional_addr(&env, &DataKey::Oracle(group_id), &oracle);

        env.events().publish(
            (symbol_short!("GroupCrtd"), group_id),
            (admin, group_id),
        );

        Ok(group_id)
    }

    /// Deposits required collateral for a member. Routes to yield_vault if configured.
    pub fn deposit_collateral(
        env: Env,
        group_id: u32,
        member: Address,
    ) -> Result<(), ContractError> {
        member.require_auth();

        let mut group = load_group(&env, group_id)?;
        if group.status == GroupStatus::Completed {
            return Err(ContractError::GroupCompleted);
        }
        if group.collateral_amount <= 0 {
            return Err(ContractError::InvalidAmount);
        }

        let idx = find_member_index(&group, &member)?;
        let mut m = group.members.get(idx).unwrap();
        if m.collateral_deposited >= group.collateral_amount {
            return Err(ContractError::CollateralAlreadyDeposited);
        }

        let needed = group.collateral_amount - m.collateral_deposited;
        let contract_addr = env.current_contract_address();
        let token_client = token::Client::new(&env, &group.token);
        token_client.transfer(&member, &contract_addr, &needed);

        if let Some(vault_addr) = load_optional_addr(&env, &DataKey::YieldVault(group_id)) {
            token_client.approve(
                &contract_addr,
                &vault_addr,
                &needed,
                &(env.ledger().sequence() + 100),
            );
            let vault = YieldVaultClient::new(&env, &vault_addr);
            vault.deposit(&contract_addr, &needed);
            group.total_vault_principal = group
                .total_vault_principal
                .checked_add(needed)
                .ok_or(ContractError::InvalidAmount)?;
        }

        m.collateral_deposited += needed;
        group.members.set(idx, m);
        save_group(&env, group_id, &group);

        env.events().publish(
            (symbol_short!("CollatDep"), group_id),
            (member, needed),
        );

        Ok(())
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

        let idx = find_member_index(&group, &member)?;
        let mut m = group.members.get(idx).unwrap();
        if m.has_contributed {
            return Err(ContractError::AlreadyContributed);
        }
        if group.collateral_amount > 0 && m.collateral_deposited < group.collateral_amount {
            return Err(ContractError::InsufficientCollateral);
        }

        verify_oracle_if_configured(&env, group_id, &group)?;

        // Transfer tokens from member to this contract (acts as escrow)
        let token_client = token::Client::new(&env, &group.token);
        token_client.transfer(&member, &env.current_contract_address(), &amount);

        m.has_contributed = true;
        group.members.set(idx, m);

        env.events().publish(
            (symbol_short!("Contrib"), group_id),
            (member, group.current_cycle, amount),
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

    /// Permissionless slashing of a defaulting member after the cycle deadline has passed.
    /// Covers the defaulter's missed contribution from their collateral and pays an optional
    /// keeper fee to the caller (enabling autonomous AI agents / keepers).
    pub fn slash_defaulter(
        env: Env,
        group_id: u32,
        caller: Address,
        defaulter: Address,
    ) -> Result<(), ContractError> {
        caller.require_auth();

        let mut group = load_group(&env, group_id)?;
        if group.status == GroupStatus::Completed {
            return Err(ContractError::GroupCompleted);
        }
        if group.status == GroupStatus::Paused {
            return Err(ContractError::GroupPaused);
        }

        let deadline = compute_cycle_deadline(&group);
        if env.ledger().timestamp() < deadline {
            return Err(ContractError::CycleDeadlineNotPassed);
        }

        let idx = find_member_index(&group, &defaulter)?;
        let mut m = group.members.get(idx).unwrap();
        if m.has_contributed {
            return Err(ContractError::AlreadyContributed);
        }

        let available = m.collateral_deposited - m.collateral_slashed;
        if available < group.contribution_amount {
            return Err(ContractError::InsufficientCollateral);
        }

        let desired_fee = group
            .contribution_amount
            .saturating_mul(group.keeper_fee_bps as i128)
            / BPS_DENOMINATOR;
        let remaining_after_contrib = available - group.contribution_amount;
        let keeper_fee = if desired_fee > remaining_after_contrib {
            remaining_after_contrib
        } else {
            desired_fee
        };

        let contract_addr = env.current_contract_address();
        let contrib_amt = group.contribution_amount;
        // Pull contribution amount from vault into contract escrow if vault is used
        if load_optional_addr(&env, &DataKey::YieldVault(group_id)).is_some() {
            withdraw_from_vault_or_escrow(&env, group_id, &mut group, &contract_addr, contrib_amt);
        }
        if keeper_fee > 0 {
            withdraw_from_vault_or_escrow(&env, group_id, &mut group, &caller, keeper_fee);
        }

        m.collateral_slashed += group.contribution_amount + keeper_fee;
        m.has_contributed = true;
        group.members.set(idx, m);

        save_group(&env, group_id, &group);
        record_reputation_delta(&env, &defaulter, 0, 1);

        env.events().publish(
            (symbol_short!("Slashed"), group_id),
            (defaulter, caller, group.contribution_amount, keeper_fee),
        );

        Ok(())
    }

    /// Evicts a defaulting member after the cycle deadline when their remaining collateral
    /// is below `contribution_amount`, preventing permanent group deadlock.
    pub fn evict_defaulter(
        env: Env,
        group_id: u32,
        caller: Address,
        defaulter: Address,
    ) -> Result<(), ContractError> {
        caller.require_auth();

        let mut group = load_group(&env, group_id)?;
        if group.status == GroupStatus::Completed {
            return Err(ContractError::GroupCompleted);
        }
        if group.status == GroupStatus::Paused {
            return Err(ContractError::GroupPaused);
        }

        let deadline = compute_cycle_deadline(&group);
        if env.ledger().timestamp() < deadline {
            return Err(ContractError::CycleDeadlineNotPassed);
        }

        let idx = find_member_index(&group, &defaulter)?;
        let m = group.members.get(idx).unwrap();
        if m.has_contributed {
            return Err(ContractError::AlreadyContributed);
        }
        let available = m.collateral_deposited - m.collateral_slashed;
        if available >= group.contribution_amount {
            return Err(ContractError::CollateralSufficientForSlash);
        }

        // Remove defaulter from members and recipient_queue
        let mut new_members: Vec<Member> = Vec::new(&env);
        for member in group.members.iter() {
            if member.address != defaulter {
                new_members.push_back(member);
            }
        }
        group.members = new_members;

        let mut new_queue: Vec<Address> = Vec::new(&env);
        for addr in group.recipient_queue.iter() {
            if addr != defaulter {
                new_queue.push_back(addr);
            }
        }
        group.recipient_queue = new_queue;
        group.total_cycles = group.members.len();

        // If fewer than 2 members remain or all cycles are now complete, refund current cycle
        // contributions and complete the group so remaining members can withdraw collateral.
        if group.members.len() < 2 || group.current_cycle > group.total_cycles {
            let token_client = token::Client::new(&env, &group.token);
            let contract_addr = env.current_contract_address();
            let mut reset_members: Vec<Member> = Vec::new(&env);
            for mut rem in group.members.iter() {
                if rem.has_contributed {
                    token_client.transfer(&contract_addr, &rem.address, &group.contribution_amount);
                    rem.has_contributed = false;
                }
                reset_members.push_back(rem);
            }
            group.members = reset_members;
            group.status = GroupStatus::Completed;
        }

        save_group(&env, group_id, &group);
        record_reputation_delta(&env, &defaulter, 0, 1);

        env.events().publish(
            (symbol_short!("Evicted"), group_id),
            (defaulter, caller, group.members.len()),
        );

        Ok(())
    }

    /// Replaces a defaulting member (whose collateral is exhausted) with a new member
    /// who deposits required collateral and takes over their remaining slot.
    pub fn replace_defaulter(
        env: Env,
        group_id: u32,
        defaulter: Address,
        replacement: Address,
    ) -> Result<(), ContractError> {
        replacement.require_auth();

        let mut group = load_group(&env, group_id)?;
        group.admin.require_auth();

        if group.status == GroupStatus::Completed {
            return Err(ContractError::GroupCompleted);
        }
        if group.status == GroupStatus::Paused {
            return Err(ContractError::GroupPaused);
        }

        let deadline = compute_cycle_deadline(&group);
        if env.ledger().timestamp() < deadline {
            return Err(ContractError::CycleDeadlineNotPassed);
        }

        if group.members.iter().any(|m| m.address == replacement) {
            return Err(ContractError::DuplicateMember);
        }

        let idx = find_member_index(&group, &defaulter)?;
        let old_member = group.members.get(idx).unwrap();
        if old_member.has_contributed {
            return Err(ContractError::AlreadyContributed);
        }
        let available = old_member.collateral_deposited - old_member.collateral_slashed;
        if available >= group.contribution_amount {
            return Err(ContractError::CollateralSufficientForSlash);
        }

        let contract_addr = env.current_contract_address();
        let token_client = token::Client::new(&env, &group.token);
        if group.collateral_amount > 0 {
            token_client.transfer(&replacement, &contract_addr, &group.collateral_amount);
            if let Some(vault_addr) = load_optional_addr(&env, &DataKey::YieldVault(group_id)) {
                token_client.approve(
                    &contract_addr,
                    &vault_addr,
                    &group.collateral_amount,
                    &(env.ledger().sequence() + 100),
                );
                let vault = YieldVaultClient::new(&env, &vault_addr);
                vault.deposit(&contract_addr, &group.collateral_amount);
                group.total_vault_principal = group
                    .total_vault_principal
                    .checked_add(group.collateral_amount)
                    .ok_or(ContractError::InvalidAmount)?;
            }
        }

        group.members.set(
            idx,
            Member {
                address: replacement.clone(),
                has_contributed: false,
                has_received: old_member.has_received,
                collateral_deposited: group.collateral_amount,
                collateral_slashed: 0,
                collateral_withdrawn: false,
            },
        );

        for i in 0..group.recipient_queue.len() {
            if group.recipient_queue.get(i).unwrap() == defaulter {
                group.recipient_queue.set(i, replacement.clone());
            }
        }

        save_group(&env, group_id, &group);
        record_reputation_delta(&env, &defaulter, 0, 1);

        env.events().publish(
            (symbol_short!("Replaced"), group_id),
            (defaulter, replacement),
        );

        Ok(())
    }

    /// Triggers the payout for the current cycle to the scheduled recipient.
    /// Permissionless once all members have contributed; pays optional keeper_fee_bps to caller.
    pub fn trigger_payout(
        env: Env,
        group_id: u32,
        caller: Address,
    ) -> Result<(), ContractError> {
        caller.require_auth();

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

        let keeper_fee = if caller != recipient && group.keeper_fee_bps > 0 {
            pot.saturating_mul(group.keeper_fee_bps as i128) / BPS_DENOMINATOR
        } else {
            0
        };
        let recipient_payout = pot - keeper_fee;

        let token_client = token::Client::new(&env, &group.token);
        let contract_addr = env.current_contract_address();
        token_client.transfer(&contract_addr, &recipient, &recipient_payout);
        if keeper_fee > 0 {
            token_client.transfer(&contract_addr, &caller, &keeper_fee);
        }

        env.events().publish(
            (symbol_short!("Payout"), group_id),
            (recipient.clone(), group.current_cycle, recipient_payout),
        );

        // Mark recipient as having received
        for i in 0..group.members.len() {
            let mut m = group.members.get(i).unwrap();
            if m.address == recipient {
                m.has_received = true;
                group.members.set(i, m);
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
        for mut m in group.members.iter() {
            m.has_contributed = false;
            reset_members.push_back(m);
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

    /// Withdraws remaining collateral (plus proportional yield from yield_vault if configured)
    /// once the group is completed.
    pub fn withdraw_collateral(
        env: Env,
        group_id: u32,
        member: Address,
    ) -> Result<i128, ContractError> {
        member.require_auth();

        let mut group = load_group(&env, group_id)?;
        if group.status != GroupStatus::Completed {
            return Err(ContractError::GroupNotCompleted);
        }

        let idx = find_member_index(&group, &member)?;
        let mut m = group.members.get(idx).unwrap();
        if m.collateral_withdrawn {
            return Err(ContractError::CollateralAlreadyWithdrawn);
        }

        let remaining = m.collateral_deposited - m.collateral_slashed;
        let mut total_payout = remaining;

        if remaining > 0 {
            if let Some(vault_addr) = load_optional_addr(&env, &DataKey::YieldVault(group_id)) {
                let vault = YieldVaultClient::new(&env, &vault_addr);
                let vault_bal = vault.balance(&env.current_contract_address());
                let yield_earned = if vault_bal > group.total_vault_principal {
                    vault_bal - group.total_vault_principal
                } else {
                    0
                };
                if yield_earned > 0 && group.total_vault_principal > 0 {
                    let yield_share = yield_earned
                        .saturating_mul(remaining)
                        / group.total_vault_principal;
                    total_payout += yield_share;
                }
                vault.withdraw(&member, &total_payout);
                if group.total_vault_principal >= remaining {
                    group.total_vault_principal -= remaining;
                } else {
                    group.total_vault_principal = 0;
                }
            } else {
                let token_client = token::Client::new(&env, &group.token);
                token_client.transfer(&env.current_contract_address(), &member, &total_payout);
            }
        }

        m.collateral_withdrawn = true;
        group.members.set(idx, m);
        save_group(&env, group_id, &group);
        record_reputation_delta(&env, &member, group.total_cycles, 0);

        env.events().publish(
            (symbol_short!("CollatWdr"), group_id),
            (member, total_payout),
        );

        Ok(total_payout)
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
    /// Permissionless for any group member or the admin so an inactive admin cannot lock funds.
    pub fn refund_cycle(
        env: Env,
        group_id: u32,
        caller: Address,
    ) -> Result<(), ContractError> {
        caller.require_auth();

        let mut group = load_group(&env, group_id)?;
        if !is_member_or_admin(&group, &caller) {
            return Err(ContractError::NotAuthorized);
        }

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
        for mut m in group.members.iter() {
            if m.has_contributed {
                token_client.transfer(&contract_addr, &m.address, &group.contribution_amount);
            }
            m.has_contributed = false;
            reset_members.push_back(m);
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

    /// Queries the configured Reflector/Pyth/RedStone oracle for the group's token price
    /// and validates freshness against `oracle_max_staleness`.
    pub fn get_oracle_price(env: Env, group_id: u32) -> Result<PriceData, ContractError> {
        let group = load_group(&env, group_id)?;
        let oracle_addr =
            load_optional_addr(&env, &DataKey::Oracle(group_id)).ok_or(ContractError::OracleNotConfigured)?;
        let oracle = PriceOracleClient::new(&env, &oracle_addr);
        let price_data = oracle
            .lastprice(&group.token)
            .ok_or(ContractError::OracleUnavailable)?;

        if group.oracle_max_staleness > 0 {
            let now = env.ledger().timestamp();
            if now.saturating_sub(price_data.timestamp) > group.oracle_max_staleness {
                return Err(ContractError::OracleStale);
            }
        }
        Ok(price_data)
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

    /// Returns a member's on-chain ROSCA reputation (completed cycles and defaults).
    pub fn get_member_reputation(env: Env, member: Address) -> MemberReputation {
        let key = DataKey::Reputation(member);
        env.storage()
            .persistent()
            .get(&key)
            .unwrap_or(MemberReputation {
                completed_cycles: 0,
                defaults: 0,
            })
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
    use soroban_sdk::{contract, contractimpl, Map};

    // Mock Yield Vault (simulates Blend v2.1 yield accrual)
    #[contract]
    pub struct MockYieldVault;

    #[contracttype]
    pub enum VaultKey {
        Token,
        Balances,
    }

    #[contractimpl]
    impl MockYieldVault {
        pub fn init(env: Env, token: Address) {
            env.storage().instance().set(&VaultKey::Token, &token);
            let balances: Map<Address, i128> = Map::new(&env);
            env.storage().instance().set(&VaultKey::Balances, &balances);
        }

        pub fn deposit(env: Env, from: Address, amount: i128) {
            from.require_auth();
            let token: Address = env.storage().instance().get(&VaultKey::Token).unwrap();
            token::Client::new(&env, &token).transfer_from(
                &env.current_contract_address(),
                &from,
                &env.current_contract_address(),
                &amount,
            );
            let mut balances: Map<Address, i128> =
                env.storage().instance().get(&VaultKey::Balances).unwrap();
            let cur = balances.get(from.clone()).unwrap_or(0);
            balances.set(from, cur + amount);
            env.storage().instance().set(&VaultKey::Balances, &balances);
        }

        pub fn accrue_yield(env: Env, account: Address, yield_amount: i128) {
            let mut balances: Map<Address, i128> =
                env.storage().instance().get(&VaultKey::Balances).unwrap();
            let cur = balances.get(account.clone()).unwrap_or(0);
            balances.set(account, cur + yield_amount);
            env.storage().instance().set(&VaultKey::Balances, &balances);
        }

        pub fn withdraw(env: Env, to: Address, amount: i128) {
            let token: Address = env.storage().instance().get(&VaultKey::Token).unwrap();
            token::Client::new(&env, &token).transfer(
                &env.current_contract_address(),
                &to,
                &amount,
            );
        }

        pub fn balance(env: Env, account: Address) -> i128 {
            let balances: Map<Address, i128> =
                env.storage().instance().get(&VaultKey::Balances).unwrap();
            balances.get(account).unwrap_or(0)
        }
    }

    // Mock Price Oracle (simulates Reflector / Pyth / RedStone)
    #[contract]
    pub struct MockOracle;

    #[contracttype]
    pub enum OracleKey {
        Price(Address),
    }

    #[contractimpl]
    impl MockOracle {
        pub fn set_price(env: Env, asset: Address, price: i128, timestamp: u64) {
            env.storage()
                .instance()
                .set(&OracleKey::Price(asset), &PriceData { price, timestamp });
        }

        pub fn lastprice(env: Env, asset: Address) -> Option<PriceData> {
            env.storage().instance().get(&OracleKey::Price(asset))
        }
    }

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

    fn create_basic_group(
        client: &RoscaContractClient,
        admin: &Address,
        token_id: &Address,
        members: &Vec<Address>,
        amount: i128,
        days: u32,
    ) -> u32 {
        client.create_group(
            admin, token_id, members, &amount, &days, &0, &0, &None, &None, &0,
        )
    }

    #[test]
    fn test_create_group_validation() {
        let (env, token_id, admin, client) = setup_env();
        let m1 = Address::generate(&env);
        let m2 = Address::generate(&env);

        let mut one_member = Vec::new(&env);
        one_member.push_back(m1.clone());
        assert_eq!(
            client.try_create_group(
                &admin, &token_id, &one_member, &100, &7, &0, &0, &None, &None, &0
            ),
            Err(Ok(ContractError::InvalidMembers))
        );

        let mut dup_members = Vec::new(&env);
        dup_members.push_back(m1.clone());
        dup_members.push_back(m1.clone());
        assert_eq!(
            client.try_create_group(
                &admin, &token_id, &dup_members, &100, &7, &0, &0, &None, &None, &0
            ),
            Err(Ok(ContractError::DuplicateMember))
        );

        let mut valid_members = Vec::new(&env);
        valid_members.push_back(m1.clone());
        valid_members.push_back(m2.clone());
        assert_eq!(
            client.try_create_group(
                &admin, &token_id, &valid_members, &0, &7, &0, &0, &None, &None, &0
            ),
            Err(Ok(ContractError::InvalidAmount))
        );

        assert_eq!(
            client.try_create_group(
                &admin, &token_id, &valid_members, &100, &0, &0, &0, &None, &None, &0
            ),
            Err(Ok(ContractError::InvalidCycleDuration))
        );

        // Keeper fee > MAX_KEEPER_FEE_BPS (500)
        assert_eq!(
            client.try_create_group(
                &admin, &token_id, &valid_members, &100, &7, &0, &501, &None, &None, &0
            ),
            Err(Ok(ContractError::InvalidKeeperFee))
        );

        let group_id = create_basic_group(&client, &admin, &token_id, &valid_members, 100, 7);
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

        let group_id = create_basic_group(&client, &admin, &token_id, &members, 100, 7);

        assert_eq!(
            client.try_contribute(&group_id, &m1, &0),
            Err(Ok(ContractError::InvalidAmount))
        );
        assert_eq!(
            client.try_contribute(&group_id, &outsider, &100),
            Err(Ok(ContractError::NotAMember))
        );

        client.contribute(&group_id, &m1, &100);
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

        let group_id = create_basic_group(&client, &admin, &token_id, &members, 100, 7);
        let token_client = TokenClient::new(&env, &token_id);

        for cycle in 1..=3 {
            let recipient = client.get_current_recipient(&group_id);

            client.contribute(&group_id, &m1, &100);
            assert_eq!(
                client.try_trigger_payout(&group_id, &admin),
                Err(Ok(ContractError::NotAllContributed))
            );

            client.contribute(&group_id, &m2, &100);
            client.contribute(&group_id, &m3, &100);

            let before_bal = token_client.balance(&recipient);
            client.trigger_payout(&group_id, &admin);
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

        assert_eq!(token_client.balance(&m1), 500);
        assert_eq!(token_client.balance(&m2), 500);
        assert_eq!(token_client.balance(&m3), 500);
    }

    #[test]
    fn test_collateral_slashing_and_keeper_fee() {
        let (env, token_id, admin, client) = setup_env();
        let m1 = Address::generate(&env);
        let m2 = Address::generate(&env);
        let keeper = Address::generate(&env);

        mint_tokens(&env, &token_id, &m1, 1000);
        mint_tokens(&env, &token_id, &m2, 1000);

        let mut members = Vec::new(&env);
        members.push_back(m1.clone());
        members.push_back(m2.clone());

        env.ledger().with_mut(|li| {
            li.timestamp = 1_000_000;
        });

        // 200 collateral, 100 contribution, 100 bps (1%) keeper fee
        let group_id = client.create_group(
            &admin, &token_id, &members, &100, &7, &200, &100, &None, &None, &0,
        );

        // Contributing without collateral must fail
        assert_eq!(
            client.try_contribute(&group_id, &m1, &100),
            Err(Ok(ContractError::InsufficientCollateral))
        );

        client.deposit_collateral(&group_id, &m1);
        client.deposit_collateral(&group_id, &m2);

        // m1 contributes, m2 defaults
        client.contribute(&group_id, &m1, &100);

        // Slashing before deadline must fail
        assert_eq!(
            client.try_slash_defaulter(&group_id, &keeper, &m2),
            Err(Ok(ContractError::CycleDeadlineNotPassed))
        );

        // Advance past deadline -> autonomous keeper slashes m2
        env.ledger().with_mut(|li| {
            li.timestamp = 1_000_000 + 7 * 86_400;
        });
        client.slash_defaulter(&group_id, &keeper, &m2);

        let token_client = TokenClient::new(&env, &token_id);
        // Keeper earned 1% of 100 = 1
        assert_eq!(token_client.balance(&keeper), 1);

        // Payout now succeeds and honest recipient gets paid!
        let recipient = client.get_current_recipient(&group_id);
        client.trigger_payout(&group_id, &keeper);
        // Pot = 200; if keeper != recipient, keeper gets 1% (2) and recipient gets 198
        if recipient != keeper {
            assert_eq!(token_client.balance(&keeper), 3);
        }

        // Complete cycle 2 normally
        client.contribute(&group_id, &m1, &100);
        client.contribute(&group_id, &m2, &100);
        client.trigger_payout(&group_id, &admin);

        // Withdraw collateral: m1 gets full 200, m2 gets 200 - 101 = 99
        let w1 = client.withdraw_collateral(&group_id, &m1);
        let w2 = client.withdraw_collateral(&group_id, &m2);
        assert_eq!(w1, 200);
        assert_eq!(w2, 99);
    }

    #[test]
    fn test_yield_vault_accrual_and_distribution() {
        let (env, token_id, admin, client) = setup_env();
        let vault_id = env.register_contract(None, MockYieldVault);
        let vault_client = MockYieldVaultClient::new(&env, &vault_id);
        vault_client.init(&token_id);

        let m1 = Address::generate(&env);
        let m2 = Address::generate(&env);
        mint_tokens(&env, &token_id, &m1, 1000);
        mint_tokens(&env, &token_id, &m2, 1000);
        // Mint extra tokens into vault to back simulated yield
        mint_tokens(&env, &token_id, &vault_id, 100);

        let mut members = Vec::new(&env);
        members.push_back(m1.clone());
        members.push_back(m2.clone());

        let group_id = client.create_group(
            &admin,
            &token_id,
            &members,
            &100,
            &7,
            &200,
            &0,
            &Some(vault_id.clone()),
            &None,
            &0,
        );

        client.deposit_collateral(&group_id, &m1);
        client.deposit_collateral(&group_id, &m2);

        // Simulate 40 tokens of Blend v2.1 yield accrued to the ROSCA contract
        vault_client.accrue_yield(&client.address, &40);

        for _ in 1..=2 {
            client.contribute(&group_id, &m1, &100);
            client.contribute(&group_id, &m2, &100);
            client.trigger_payout(&group_id, &admin);
        }

        // m1 withdraws first: principal 200 + 50% of 40 yield = 220
        let w1 = client.withdraw_collateral(&group_id, &m1);
        assert_eq!(w1, 220);
    }

    #[test]
    fn test_oracle_price_and_staleness() {
        let (env, token_id, admin, client) = setup_env();
        let oracle_id = env.register_contract(None, MockOracle);
        let oracle_client = MockOracleClient::new(&env, &oracle_id);

        let m1 = Address::generate(&env);
        let m2 = Address::generate(&env);
        let mut members = Vec::new(&env);
        members.push_back(m1);
        members.push_back(m2);

        env.ledger().with_mut(|li| {
            li.timestamp = 1_000_000;
        });

        let group_id = client.create_group(
            &admin,
            &token_id,
            &members,
            &100,
            &7,
            &0,
            &0,
            &None,
            &Some(oracle_id.clone()),
            &300, // 5 min max staleness
        );

        // No price set yet -> OracleUnavailable
        assert_eq!(
            client.try_get_oracle_price(&group_id),
            Err(Ok(ContractError::OracleUnavailable))
        );

        oracle_client.set_price(&token_id, &100_000_000, &999_900);
        let price = client.get_oracle_price(&group_id);
        assert_eq!(price.price, 100_000_000);

        // Advance past staleness window
        env.ledger().with_mut(|li| {
            li.timestamp = 1_000_500;
        });
        assert_eq!(
            client.try_get_oracle_price(&group_id),
            Err(Ok(ContractError::OracleStale))
        );
    }

    #[test]
    fn test_permissionless_refund_after_deadline() {
        let (env, token_id, admin, client) = setup_env();
        let m1 = Address::generate(&env);
        let m2 = Address::generate(&env);
        let outsider = Address::generate(&env);
        mint_tokens(&env, &token_id, &m1, 500);
        mint_tokens(&env, &token_id, &m2, 500);

        let mut members = Vec::new(&env);
        members.push_back(m1.clone());
        members.push_back(m2.clone());

        env.ledger().with_mut(|li| {
            li.timestamp = 1_000_000;
        });

        let group_id = create_basic_group(&client, &admin, &token_id, &members, 100, 7);
        client.contribute(&group_id, &m1, &100);

        let token_client = TokenClient::new(&env, &token_id);
        assert_eq!(token_client.balance(&m1), 400);

        assert_eq!(
            client.try_refund_cycle(&group_id, &m1),
            Err(Ok(ContractError::CycleDeadlineNotPassed))
        );

        env.ledger().with_mut(|li| {
            li.timestamp = 1_000_000 + 604_800;
        });

        // Outsider cannot refund, but member m1 can (even without admin)
        assert_eq!(
            client.try_refund_cycle(&group_id, &outsider),
            Err(Ok(ContractError::NotAuthorized))
        );
        client.refund_cycle(&group_id, &m1);
        assert_eq!(token_client.balance(&m1), 500);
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

        let group_id = create_basic_group(&client, &admin, &token_id, &members, 100, 7);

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
            client.try_trigger_payout(&group_id, &admin),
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
    fn test_bounds_validation() {
        let (env, token_id, admin, client) = setup_env();
        let m1 = Address::generate(&env);
        let m2 = Address::generate(&env);

        let mut valid_members = Vec::new(&env);
        valid_members.push_back(m1);
        valid_members.push_back(m2);

        assert_eq!(
            client.try_create_group(
                &admin, &token_id, &valid_members, &-10, &7, &0, &0, &None, &None, &0
            ),
            Err(Ok(ContractError::InvalidAmount))
        );

        assert_eq!(
            client.try_create_group(
                &admin, &token_id, &valid_members, &100, &366, &0, &0, &None, &None, &0
            ),
            Err(Ok(ContractError::InvalidCycleDuration))
        );

        let mut too_many = Vec::new(&env);
        for _ in 0..=MAX_MEMBERS {
            too_many.push_back(Address::generate(&env));
        }
        assert_eq!(
            client.try_create_group(
                &admin, &token_id, &too_many, &100, &7, &0, &0, &None, &None, &0
            ),
            Err(Ok(ContractError::InvalidMembers))
        );
    }

    #[test]
    fn test_evict_defaulter_prevents_deadlock() {
        let (env, token_id, admin, client) = setup_env();
        let m1 = Address::generate(&env);
        let m2 = Address::generate(&env);
        let m3 = Address::generate(&env);
        let keeper = Address::generate(&env);

        mint_tokens(&env, &token_id, &m1, 1000);
        mint_tokens(&env, &token_id, &m2, 1000);
        mint_tokens(&env, &token_id, &m3, 1000);

        let mut members = Vec::new(&env);
        members.push_back(m1.clone());
        members.push_back(m2.clone());
        members.push_back(m3.clone());

        env.ledger().with_mut(|li| {
            li.timestamp = 1_000_000;
        });

        // Collateral = 100 (covers 1 default, not 2)
        let group_id = client.create_group(
            &admin, &token_id, &members, &100, &7, &100, &0, &None, &None, &0,
        );
        client.deposit_collateral(&group_id, &m1);
        client.deposit_collateral(&group_id, &m2);
        client.deposit_collateral(&group_id, &m3);

        // Cycle 1: m3 defaults, gets slashed (collateral now 0)
        client.contribute(&group_id, &m1, &100);
        client.contribute(&group_id, &m2, &100);
        env.ledger().with_mut(|li| {
            li.timestamp = 1_000_000 + 7 * 86_400;
        });
        client.slash_defaulter(&group_id, &keeper, &m3);
        client.trigger_payout(&group_id, &admin);

        // Cycle 2: m3 defaults again; insufficient collateral to slash -> evict!
        client.contribute(&group_id, &m1, &100);
        client.contribute(&group_id, &m2, &100);
        env.ledger().with_mut(|li| {
            li.timestamp = 1_000_000 + 14 * 86_400;
        });
        assert_eq!(
            client.try_slash_defaulter(&group_id, &keeper, &m3),
            Err(Ok(ContractError::InsufficientCollateral))
        );
        client.evict_defaulter(&group_id, &keeper, &m3);

        // Cycle 2 can now pay out to remaining recipient, and group completes
        client.trigger_payout(&group_id, &admin);
        let status = client.get_group_status(&group_id);
        assert_eq!(status.status, GroupStatus::Completed);
        assert_eq!(status.members.len(), 2);

        // Honest members withdraw their full 100 collateral
        assert_eq!(client.withdraw_collateral(&group_id, &m1), 100);
        assert_eq!(client.withdraw_collateral(&group_id, &m2), 100);
    }

    #[test]
    fn test_active_oracle_check_on_contribute() {
        let (env, token_id, admin, client) = setup_env();
        let oracle_id = env.register_contract(None, MockOracle);
        let oracle_client = MockOracleClient::new(&env, &oracle_id);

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

        let group_id = client.create_group(
            &admin,
            &token_id,
            &members,
            &100,
            &7,
            &0,
            &0,
            &None,
            &Some(oracle_id),
            &300,
        );

        // Fresh positive price -> contribute succeeds
        oracle_client.set_price(&token_id, &100_000_000, &999_900);
        client.contribute(&group_id, &m1, &100);

        // Stale price -> m2 contribute fails with OracleStale
        env.ledger().with_mut(|li| {
            li.timestamp = 1_000_500;
        });
        assert_eq!(
            client.try_contribute(&group_id, &m2, &100),
            Err(Ok(ContractError::OracleStale))
        );
    }

    #[test]
    fn test_replace_defaulter_and_reputation() {
        let (env, token_id, admin, client) = setup_env();
        let m1 = Address::generate(&env);
        let m2 = Address::generate(&env);
        let m3 = Address::generate(&env);
        let replacement = Address::generate(&env);
        let keeper = Address::generate(&env);

        mint_tokens(&env, &token_id, &m1, 1000);
        mint_tokens(&env, &token_id, &m2, 1000);
        mint_tokens(&env, &token_id, &m3, 1000);
        mint_tokens(&env, &token_id, &replacement, 1000);

        let mut members = Vec::new(&env);
        members.push_back(m1.clone());
        members.push_back(m2.clone());
        members.push_back(m3.clone());

        env.ledger().with_mut(|li| {
            li.timestamp = 1_000_000;
        });

        let group_id = client.create_group(
            &admin, &token_id, &members, &100, &7, &100, &0, &None, &None, &0,
        );
        client.deposit_collateral(&group_id, &m1);
        client.deposit_collateral(&group_id, &m2);
        client.deposit_collateral(&group_id, &m3);

        // Cycle 1: m3 defaults -> slashed (collateral now 0)
        client.contribute(&group_id, &m1, &100);
        client.contribute(&group_id, &m2, &100);
        env.ledger().with_mut(|li| {
            li.timestamp = 1_000_000 + 7 * 86_400;
        });
        client.slash_defaulter(&group_id, &keeper, &m3);
        client.trigger_payout(&group_id, &admin);

        // Cycle 2: m3 defaults again -> replaced by `replacement`
        client.contribute(&group_id, &m1, &100);
        client.contribute(&group_id, &m2, &100);
        env.ledger().with_mut(|li| {
            li.timestamp = 1_000_000 + 14 * 86_400;
        });
        client.replace_defaulter(&group_id, &m3, &replacement);
        client.contribute(&group_id, &replacement, &100);
        client.trigger_payout(&group_id, &admin);

        // Cycle 3
        client.contribute(&group_id, &m1, &100);
        client.contribute(&group_id, &m2, &100);
        client.contribute(&group_id, &replacement, &100);
        client.trigger_payout(&group_id, &admin);

        assert_eq!(client.get_group_status(&group_id).status, GroupStatus::Completed);
        assert_eq!(client.withdraw_collateral(&group_id, &m1), 100);
        assert_eq!(client.withdraw_collateral(&group_id, &replacement), 100);

        let rep_m3 = client.get_member_reputation(&m3);
        assert_eq!(rep_m3.defaults, 2);
        let rep_m1 = client.get_member_reputation(&m1);
        assert_eq!(rep_m1.completed_cycles, 3);
        assert_eq!(rep_m1.defaults, 0);
    }
}
