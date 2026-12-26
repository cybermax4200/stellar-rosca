# Stellar ROSCA Architecture

This document provides a high-level overview of the Stellar ROSCA (Rotating Savings and Credit Association) system architecture.

## System Overview

The system consists of a Node.js backend that orchestrates interactions between users, the Stellar Network, and Soroban smart contracts.

```text
+----------+      +------------------+      +-------------------+
|  User    | <--> |  Backend API     | <--> |  Stellar Network  |
| (Client) |      | (Node.js/Express)|      | (Horizon/Soroban) |
+----------+      +------------------+      +-------------------+
                          |                          |
                          v                          v
                  +------------------+      +-------------------+
                  |  In-Memory Store |      |  Smart Contract   |
                  |  (Future: DB)    |      |  (Soroban WASM)   |
                  +------------------+      +-------------------+
```

### Technical Stack

- **Backend**: Node.js, Express
- **Stellar Integration**: `@stellar/stellar-sdk`
- **Smart Contracts**: Soroban (Rust)
- **Frontend**: Next.js + TailwindCSS

---

## Group Creation Flow

The following steps occur when a new ROSCA group is created:

1. **User Request**: The user submits admin credentials, a list of member public keys, contribution amounts, and cycle duration to the `/api/groups/create` endpoint.
2. **Validation**: The backend validates the input (e.g., minimum 2 members, positive contribution amount).
3. **Treasury Generation**: The backend generates a new Stellar keypair to serve as the group's multisig treasury.
4. **Funding**: The backend uses Friendbot (on testnet) to fund the newly created treasury account with initial XLM.
5. **Multisig Configuration**: A transaction is built and submitted to Stellar to add all group members as signers (weight 1 each) and set thresholds.
6. **State Persistence**: The group details (metadata, treasury public key, shuffled recipient queue) are stored in the backend.
7. **Response**: The backend returns the full group object to the user.

---

## Soroban Contract Architecture

The `rosca` Soroban contract is the on-chain source of truth for group state. It is written in Rust and compiled to WASM for deployment on the Stellar network.

### Storage layout

| Key              | Storage type | Value                                    |
| ---------------- | ------------ | ---------------------------------------- |
| `GroupCounter`   | Instance     | `u32` — auto-incrementing group ID       |
| `Group(id)`      | Persistent   | `Group` struct                           |
| `YieldVault(id)` | Persistent   | Optional `Address` (Blend v2.1 adapter)  |
| `Oracle(id)`     | Persistent   | Optional `Address` (Reflector/Pyth feed) |

### Data types

```
Group {
  admin:               Address
  token:               Address        // token contract used for contributions
  members:             Vec<Member>
  contribution_amount: i128
  cycle_duration_days: u32
  current_cycle:       u32
  recipient_queue:     Vec<Address>   // shuffled at creation; front = next recipient
  total_cycles:        u32
  status:              GroupStatus    // Active | Completed | Paused
}

Member {
  address:         Address
  has_contributed: bool               // reset each cycle
  has_received:    bool               // permanent record
}
```

### Exported functions

| Function                | Auth required   | Description                                                                   |
| ----------------------- | --------------- | ----------------------------------------------------------------------------- |
| `create_group`          | admin           | Creates a group with optional collateral, keeper fee, yield vault, and oracle |
| `deposit_collateral`    | member          | Deposits required collateral (routes to `yield_vault` if configured)          |
| `contribute`            | member          | Validates collateral + oracle freshness, transfers to escrow, emits `Contrib` |
| `slash_defaulter`       | caller (any)    | Permissionless after deadline: slashes defaulter collateral + pays keeper fee |
| `evict_defaulter`       | caller (any)    | Permissionless after deadline when collateral < contribution; prevents deadlock |
| `trigger_payout`        | caller (any)    | Pays pot to next recipient (minus optional keeper fee), advances cycle        |
| `withdraw_collateral`   | member          | Claims remaining collateral + proportional yield vault profit after completion|
| `pause_group`           | admin           | Pauses an active group, emits `Paused`                                        |
| `unpause_group`         | admin           | Resumes a paused group and resets cycle timer, emits `Unpaused`               |
| `refund_cycle`          | member or admin | Refunds current cycle contributors after deadline passes                      |
| `get_oracle_price`      | none            | Read-only: queries configured price oracle and checks staleness               |
| `get_current_recipient` | none            | Read-only: returns front of queue                                             |
| `get_group_status`      | none            | Read-only: returns full `Group` struct                                        |
| `list_group_count`      | none            | Read-only: returns total created groups                                       |

### Recipient queue shuffle

True randomness is not available on-chain because every validator must independently reproduce the same execution result. The queue is shuffled at group creation using a deterministic LCG (Linear Congruential Generator) seeded from `env.ledger().timestamp()`. This is predictable by a sophisticated admin who times their transaction — a production deployment should use a commit-reveal scheme or a verifiable randomness oracle (e.g. Pyth Entropy).

### Events emitted

| Topic                   | Data                         | When                    |
| ----------------------- | ---------------------------- | ----------------------- |
| `(GroupCrtd, group_id)` | `(admin, group_id)`          | Group created           |
| `(Contrib, group_id)`   | `(member, cycle, amount)`    | Member contributes      |
| `(AllCtrb, group_id)`   | `(group_id, cycle)`          | All members contributed |
| `(Payout, group_id)`    | `(recipient, cycle, amount)` | Payout sent             |

---

## Contribution + Payout Sequence

```
Member 1        Member 2        Member 3        Backend API     Soroban Contract
   |               |               |               |                   |
   |-- POST /contribute ---------->|               |                   |
   |               |               |  recordContribution()             |
   |               |               |               |-- token.transfer->|
   |               |               |               |   (M1 -> escrow)  |
   |               |               |               |<-- Contrib event--|
   |<-- { txHash, allContributed: false } ---------|                   |
   |               |               |               |                   |
   |               |-- POST /contribute ---------->|                   |
   |               |               |  recordContribution()             |
   |               |               |               |-- token.transfer->|
   |               |               |               |<-- Contrib event--|
   |               |<-- { txHash, allContributed: false } -------------|
   |               |               |               |                   |
   |               |               |-- POST /contribute ------------->|
   |               |               |  recordContribution()             |
   |               |               |               |-- token.transfer->|
   |               |               |               |<-- AllCtrb event--|
   |               |               |<-- { txHash, allContributed: true }
   |               |               |               |                   |
   |               |               |  POST /payout |                   |
   |               |               |               |-- trigger_payout->|
   |               |               |               |   verify all paid |
   |               |               |               |   transfer pot -->| (escrow -> recipient)
   |               |               |               |   advance cycle   |
   |               |               |               |<-- Payout event---|
   |               |               |               |                   |
   |               |               |               | (cycle repeats)   |
```

---

## Data Flow

- **Persistence**: Group configurations, cycle contributions, and transaction history are persisted atomically to a JSON store (`backend/src/store.js`, configurable via `DB_PATH`).
- **Soroban & Wallet Signing**: The backend (`backend/src/soroban.js`) prepares unsigned XDR transactions for client-side signing via Freighter in the Next.js frontend, and supports direct testnet signing for automated flows.
- **Funds**: All member contributions are held in the Soroban contract as escrow until `trigger_payout` (or `refund_cycle` after deadline) is called.
- **Logic**: Core payout rules, exact contribution validation, pause/refund safety, TTL extension, and cycle progression are enforced by the Soroban contract.

---

## Security Considerations

### Why multisig matters for the group treasury

The group treasury account is configured as a multisig account on Stellar. Each member is added as a signer with weight 1, and the payout threshold is set to a majority. This means:

- No single member (including the admin) can unilaterally drain the treasury.
- A payout transaction requires signatures from a quorum of members, preventing theft by a compromised admin key.
- The on-chain multisig acts as a second layer of protection alongside the Soroban contract's own authorization checks.

### What happens if a member stops contributing

Currently the contract does not enforce a deadline within a cycle — `trigger_payout` simply panics with `NotAllContributed` if any member hasn't paid. This means:

- A non-contributing member blocks the entire group from receiving their payout.
- A future improvement is to add a `cycle_deadline` field and allow the admin (or a majority vote) to slash or remove a non-contributing member after the deadline passes.
- Until then, group members should vet participants carefully before forming a circle.

### Admin privileges and limitations

The admin's role is intentionally narrow:

- `create_group` requires `admin.require_auth()` — only the admin can create the group.
- The admin has no special power to call `contribute` or `trigger_payout` on behalf of others; those require the acting member's own auth.
- The admin cannot change the recipient queue or contribution amount after creation — the contract stores these immutably at creation time.
- The admin key should be kept secure; if lost, group creation is the only affected operation. Existing groups continue to function without it.
