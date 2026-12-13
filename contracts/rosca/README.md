# Rosca Smart Contract

This contract implements the core logic for a Rotating Savings and Credit Association (ROSCA) on the Soroban smart contract platform.

## Live Testnet Deployment

- **Contract ID:** `CAYMILJVBSRQF7MACKH2NB77WLGHU6CAZRJLHCTQNM2COUW6AN25DBJK`
- **Explorer:** [Stellar Expert (Testnet)](https://stellar.expert/explorer/testnet/contract/CAYMILJVBSRQF7MACKH2NB77WLGHU6CAZRJLHCTQNM2COUW6AN25DBJK)

## Overview

The ROSCA contract allows users to create groups where members contribute a fixed amount of tokens at regular intervals. In each cycle, one member of the group receives the total pool of contributions. This process continues until every member has received a payout.

## Functions

### `create_group`
Initializes a new ROSCA group with a specified administrator, token contract, members, contribution amount, and cycle duration. Enforces `2..=50` unique members (`MAX_MEMBERS = 50`), positive `contribution_amount`, and `1..=365` days (`MAX_CYCLE_DURATION_DAYS = 365`).
- **Parameters**: `admin`, `token`, `members`, `contribution_amount`, `cycle_duration_days`
- **Returns**: `Result<u32, ContractError>` (`group_id`)

### `contribute`
Validates the exact `contribution_amount` and transfers tokens from a member to the contract escrow for the current cycle.
- **Parameters**: `group_id`, `member`, `amount`
- **Returns**: `Result<(), ContractError>`

### `trigger_payout`
Distributes the collected pot to the current recipient and advances the group to the next cycle.
- **Parameters**: `group_id`
- **Returns**: `Result<(), ContractError>`

### `pause_group` / `unpause_group`
Admin-only controls to pause an active group or resume a paused group.
- **Parameters**: `group_id`
- **Returns**: `Result<(), ContractError>`

### `refund_cycle`
Admin-only safety mechanism to refund current-cycle contributors from escrow after `cycle_duration_days` has elapsed.
- **Parameters**: `group_id`
- **Returns**: `Result<(), ContractError>`

### `get_current_recipient`
Returns the address of the member who is next in line to receive the payout.
- **Parameters**: `group_id`
- **Returns**: `Result<Address, ContractError>`

### `get_group_status`
Retrieves the current state and configuration of a group.
- **Parameters**: `group_id`
- **Returns**: `Result<Group, ContractError>`

### `list_group_count`
Returns the total number of groups created on the contract.
- **Returns**: `u32`

### `get_cycle_deadline`
Returns the unix timestamp (in seconds) when the current cycle's deadline expires.
- **Parameters**: `group_id`
- **Returns**: `Result<u64, ContractError>`

### `is_cycle_overdue`
Returns `true` if the group is not completed and the current ledger timestamp is at or past the cycle deadline.
- **Parameters**: `group_id`
- **Returns**: `Result<bool, ContractError>`

## Build and Test

### How to Build
To compile the contract to WASM, run:
```bash
stellar contract build
```

### How to Run Tests
To execute the contract unit tests, run:
```bash
cargo test
```
