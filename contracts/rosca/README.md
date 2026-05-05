# Rosca Smart Contract

This contract implements the core logic for a Rotating Savings and Credit Association (ROSCA) on the Soroban smart contract platform.

## Overview

The ROSCA contract allows users to create groups where members contribute a fixed amount of funds at regular intervals. In each cycle, one member of the group receives the total pool of contributions. This process continues until every member has received a payout.

## Functions

### `create_group`
Initializes a new ROSCA group with a specified administrator, members, contribution amount, and cycle duration.
- **Parameters**: `admin`, `members`, `contribution_amount`, `cycle_duration_days`
- **Returns**: `group_id` (u32)

### `contribute`
Allows a member to contribute their share to the group for the current cycle.
- **Parameters**: `group_id`, `member`, `amount`

### `get_current_recipient`
Returns the address of the member who is next in line to receive the payout.
- **Parameters**: `group_id`
- **Returns**: `Address`

### `trigger_payout`
Distributes the collected funds to the current recipient and advances the group to the next cycle.
- **Parameters**: `group_id`

### `get_group_status`
Retrieves the current state and configuration of a group.
- **Parameters**: `group_id`
- **Returns**: `Group` (struct)

## Build and Test

### How to Build
To compile the contract to WASM, run:
```bash
soroban contract build
```

### How to Run Tests
To execute the contract tests, run:
```bash
cargo test
```

---
**Note:** Implementation in progress.
