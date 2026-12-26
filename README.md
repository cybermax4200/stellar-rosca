# Stellar ROSCA

<div align="center">

![Status](https://img.shields.io/badge/status-Testnet%20Live-brightgreen?style=for-the-badge)
![License](https://img.shields.io/badge/License-MIT-green?style=for-the-badge)
![Stellar](https://img.shields.io/badge/Stellar-Soroban-7D00FF?style=for-the-badge&logo=stellar)
![Rust](https://img.shields.io/badge/Rust-2021-000000?style=for-the-badge&logo=rust)
![Node](https://img.shields.io/badge/Node.js-18%2B-339933?style=for-the-badge&logo=nodedotjs)
![Next.js](https://img.shields.io/badge/Next.js-14-000000?style=for-the-badge&logo=nextdotjs)

**Decentralized savings circles (ROSCAs) built on Stellar and Soroban.**

[Overview](#-overview) • [Features](#-features) • [Quick Start](#-quick-start) • [API](#-api-reference) • [Smart Contract](#-smart-contract) • [Contributing](#-contributing) • [Roadmap](#-roadmap)

</div>

---

## 📋 Table of Contents

- [Overview](#-overview)
- [Features](#-features)
- [Architecture](#-architecture)
- [Tech Stack](#-tech-stack)
- [Quick Start](#-quick-start)
- [Project Structure](#-project-structure)
- [Smart Contract](#-smart-contract)
- [API Reference](#-api-reference)
- [Testing](#-testing)
- [Deployment](#-deployment)
- [Contributing](#-contributing)
- [Roadmap](#-roadmap)
- [FAQ](#-faq)
- [License](#-license)

---

## 🌍 Overview

**Stellar ROSCA** is a decentralized implementation of the Rotating Savings and Credit Association — a group savings model where members contribute a fixed amount each cycle and one member receives the entire pool, rotating until everyone has been paid out.

Known as _Chamas_ in Kenya, _Susus_ in West Africa, and _Tontines_ across the diaspora, ROSCAs are a vital financial tool for millions of people worldwide. Traditional ROSCAs rely on trust and physical proximity. This project puts the logic on-chain.

### Why Stellar ROSCA?

- 🔒 **Trustless** — contribution rules and payout logic enforced by a Soroban smart contract, not a person
- 🏦 **Multisig treasury** — group funds held in a Stellar multisig account; no single member can drain it
- 🌐 **Globally accessible** — anyone with a Stellar wallet can participate
- ⚡ **Fast and cheap** — Stellar settles in ~5 seconds at a fraction of a cent per transaction
- 📖 **Transparent** — every contribution and payout is an immutable on-chain record

---

## ✨ Features

### Smart Contract

- ✅ Create ROSCA groups with configurable members, contribution amount, and cycle length
- ✅ Deterministic recipient queue shuffled at group creation
- ✅ Per-cycle contribution tracking with duplicate prevention
- ✅ Token escrow — funds held in contract until payout is triggered
- ✅ Automated payout to next recipient when all members have contributed
- ✅ Collateral protection (`deposit_collateral`, `slash_defaulter`, `evict_defaulter`, `withdraw_collateral`) to prevent early-recipient default and cycle deadlocks
- ✅ Yield-bearing collateral adapter (`YieldVault` interface compatible with Blend v2.1) with proportional yield distribution on completion
- ✅ Price oracle validation (`PriceOracle` interface compatible with Reflector / Pyth / RedStone) with staleness checks
- ✅ Permissionless overdue refunds (`refund_cycle` by any member or admin) and keeper fee incentives (`keeper_fee_bps`) for AI agents / keepers

### Backend API

- ✅ Group creation with Stellar multisig treasury provisioning or non-custodial public key
- ✅ Soroban RPC client (`soroban.js`) for unsigned XDR preparation & submission
- ✅ Persistent JSON file store (`store.js`) with transaction history
- ✅ Contribution submission, validation, and all-contributed detection
- ✅ Cycle payout execution, member management, and status endpoints
- ✅ RESTful JSON API with proper error codes (`400`, `403`, `404`, `409`)

### Frontend

- ✅ Group dashboard with live API data and demo fallback
- ✅ Interactive circle creation and group detail / contribution / payout UI
- ✅ Cycle progress visualization and transaction history
- ✅ Multi-dollar settlement asset support (`USDC`, `USDT0`, `USDe`, `PYUSD`, `EURC`, `YLDS`, `XLM`)
- ✅ Varial (ex-Freighter), Freighter, and MetaMask Stellar wallet integration (+ manual address view mode)
- ✅ Collateral deposit, slash, eviction, and withdrawal actions on the group detail page

---

## 🏗️ Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                  Frontend (Next.js / React)                  │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐      │
│  │  Group Card  │  │Cycle Progress│  │  Dashboard   │      │
│  └──────────────┘  └──────────────┘  └──────────────┘      │
└─────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────┐
│                  Backend API (Node.js / Express)             │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐      │
│  │ Group Routes │  │ Contribution │  │Stellar Client│      │
│  └──────────────┘  └──────────────┘  └──────────────┘      │
└─────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────┐
│                  Stellar Network (Soroban)                   │
│  ┌──────────────────────────────────────────────────────┐   │
│  │              ROSCA Contract (Rust)                   │   │
│  │  - create_group()       - trigger_payout()           │   │
│  │  - contribute()         - get_group_status()         │   │
│  │  - get_current_recipient()                           │   │
│  └──────────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────────┘
```

### Contribution + Payout Flow

```
Member 1        Member 2        Member 3        Backend         Contract
   │               │               │               │               │
   ├─POST /contribute──────────────►               │               │
   │               │               │  recordContribution()         │
   │               │               │               ├─token.transfer►
   │               │               │               ◄─Contrib event─┤
   ◄─{ txHash, allContributed: false }─────────────┤               │
   │               │               │               │               │
   │               ├─POST /contribute──────────────►               │
   │               │               │               ├─token.transfer►
   │               │               │               ◄─Contrib event─┤
   │               ◄─{ txHash, allContributed: false }─────────────┤
   │               │               │               │               │
   │               │               ├─POST /contribute──────────────►
   │               │               │               ├─token.transfer►
   │               │               │               ◄─AllCtrb event─┤
   │               │               ◄─{ txHash, allContributed: true }
   │               │               │               │               │
   │               │               │  POST /payout │               │
   │               │               │               ├─trigger_payout►
   │               │               │               │  verify + pay │
   │               │               │               ◄─Payout event──┤
   │               │               │               │  cycle++      │
```

---

## 🛠️ Tech Stack

### Smart Contract

| Technology      | Version | Purpose                          |
| --------------- | ------- | -------------------------------- |
| **Rust**        | 2021    | Contract language                |
| **Soroban SDK** | 20.0.0  | Stellar smart contract framework |

### Backend

| Technology               | Version | Purpose                     |
| ------------------------ | ------- | --------------------------- |
| **Node.js**              | 18+     | Runtime                     |
| **Express**              | 4.19    | HTTP framework              |
| **@stellar/stellar-sdk** | 11.3    | Stellar network interaction |
| **Jest**                 | 29      | Testing                     |

### Frontend

| Technology      | Version | Purpose         |
| --------------- | ------- | --------------- |
| **Next.js**     | 14      | React framework |
| **React**       | 18      | UI              |
| **TailwindCSS** | 3.4     | Styling         |

---

## 🚀 Quick Start

**Prerequisites:** [Node.js 18+](https://nodejs.org/) · [Rust](https://rustup.rs/) · [Stellar CLI](https://developers.stellar.org/docs/tools/developer-tools/cli/stellar-cli)

### 1. Clone and configure

```bash
git clone https://github.com/cybermax4200/stellar-rosca.git
cd stellar-rosca
cp backend/.env.example backend/.env
# Edit backend/.env — set STELLAR_NETWORK, HORIZON_URL, etc.
```

### 2. Install dependencies

```bash
cd backend && npm install && cd ..
cd frontend && npm install && cd ..
```

### 3. Start the backend

```bash
cd backend && npm run dev
```

Verify it's running:

```bash
curl http://localhost:3000/health
# { "status": "ok", "network": "testnet" }
```

### 4. Start the frontend _(optional)_

```bash
cd frontend && npm run dev
# http://localhost:3001
```

---

## 📁 Project Structure

```
stellar-rosca/
├── contracts/
│   └── rosca/
│       ├── src/
│       │   └── lib.rs          # Contract logic — create_group, contribute, trigger_payout
│       └── Cargo.toml
├── backend/
│   ├── src/
│   │   ├── index.js            # Express server entry point
│   │   ├── group.js            # Group lifecycle, status, and members
│   │   ├── contribution.js     # Contribution validation + tx submission
│   │   ├── payout.js           # Cycle payout execution + queue rotation
│   │   ├── soroban.js          # Soroban RPC client + XDR builders
│   │   ├── indexer.js          # Soroban RPC getEvents state reconciler
│   │   ├── anchor.js           # SEP-24 Stellar Anchor interactive URL helper
│   │   ├── stellar.js          # Horizon client + multisig helpers
│   │   ├── store.js            # SQLite store (node:sqlite) with JSON fallback
│   │   └── routes/
│   │       └── groups.js       # REST route handlers
│   ├── tests/
│   │   ├── group.test.js
│   │   ├── contribution.test.js
│   │   ├── payout.test.js
│   │   ├── routes.test.js
│   │   └── soroban.test.js
│   └── package.json
├── frontend/
│   ├── components/             # Navbar, GroupCard, CycleProgress
│   ├── context/                # WalletContext (Freighter + manual mode)
│   ├── lib/                    # API client + wallet helpers
│   ├── pages/                  # Home, Dashboard, Create Group, Group Detail
│   └── styles/
├── docs/
│   ├── architecture.md         # Full system design + security model
│   └── api.md                  # Complete API reference
├── .github/
│   └── ISSUE_TEMPLATE/
│       ├── bug_report.md
│       └── feature_request.md
└── CONTRIBUTING.md
```

---

## 📜 Smart Contract

The `rosca` Soroban contract is the on-chain source of truth. It handles authorization, token escrow, and payout logic. Written in Rust, compiled to WASM.

### Contract Functions

#### `create_group`

Creates a new ROSCA group and shuffles the recipient queue.

```rust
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
) -> Result<u32, ContractError>
```

#### `contribute`

Validates exact `contribution_amount`, transfers tokens from a member to the contract escrow, and records the contribution.

```rust
pub fn contribute(
    env: Env,
    group_id: u32,
    member: Address,
    amount: i128,
) -> Result<(), ContractError>
```

#### `trigger_payout`

Verifies all members have contributed, transfers the full pot to the next recipient, and advances the cycle.

```rust
pub fn trigger_payout(env: Env, group_id: u32, caller: Address) -> Result<(), ContractError>
```

#### `deposit_collateral` / `slash_defaulter` / `evict_defaulter` / `withdraw_collateral`

Collateral protection against defaults (with optional `keeper_fee_bps` rewards and `YieldVault` profit sharing).

```rust
pub fn deposit_collateral(env: Env, group_id: u32, member: Address) -> Result<(), ContractError>
pub fn slash_defaulter(env: Env, group_id: u32, caller: Address, defaulter: Address) -> Result<(), ContractError>
pub fn evict_defaulter(env: Env, group_id: u32, caller: Address, defaulter: Address) -> Result<(), ContractError>
pub fn withdraw_collateral(env: Env, group_id: u32, member: Address) -> Result<i128, ContractError>
```

#### `pause_group` / `unpause_group`

Admin-only circuit breakers to pause an active group or resume a paused group.

```rust
pub fn pause_group(env: Env, group_id: u32) -> Result<(), ContractError>
pub fn unpause_group(env: Env, group_id: u32) -> Result<(), ContractError>
```

#### `refund_cycle`

Permissionless safety valve (any group member or admin) that refunds all current-cycle contributors from escrow once `cycle_duration_days` has elapsed.

```rust
pub fn refund_cycle(env: Env, group_id: u32, caller: Address) -> Result<(), ContractError>
```

#### `get_current_recipient` / `get_group_status` / `list_group_count`

Read-only queries for the current recipient, full `Group` state, and total group count.

```rust
pub fn get_current_recipient(env: Env, group_id: u32) -> Result<Address, ContractError>
pub fn get_group_status(env: Env, group_id: u32) -> Result<Group, ContractError>
pub fn list_group_count(env: Env) -> u32
```

### Error Codes

| Code | Variant                  | Description                                      |
| ---- | ------------------------ | ------------------------------------------------ |
| `1`  | `GroupNotFound`          | Group does not exist in storage                  |
| `2`  | `NotAMember`             | Caller is not a member of the group              |
| `3`  | `AlreadyContributed`     | Member has already contributed this cycle        |
| `4`  | `NotAllContributed`      | Payout attempted before all members contributed  |
| `5`  | `GroupCompleted`         | All cycles have finished                         |
| `6`  | `InvalidAmount`          | Amount is `<= 0` or does not match group amount  |
| `7`  | `InvalidMembers`         | Fewer than 2 members provided                    |
| `8`  | `DuplicateMember`        | Duplicate member address in group                |
| `9`  | `InvalidCycleDuration`   | Cycle duration must be greater than `0` days     |
| `10` | `GroupPaused`                  | Operation blocked while group is paused             |
| `11` | `CycleDeadlineNotPassed`       | Action attempted before cycle deadline elapsed      |
| `12` | `NotPaused`                    | Unpause attempted on a group that is not paused     |
| `13` | `InsufficientCollateral`       | Missing or exhausted collateral for action          |
| `14` | `CollateralAlreadyDeposited`   | Member already deposited required collateral        |
| `15` | `CollateralAlreadyWithdrawn`   | Member already withdrew collateral                  |
| `16` | `GroupNotCompleted`            | Collateral withdrawal before group completion       |
| `17` | `InvalidKeeperFee`             | Keeper fee exceeds `500` bps (5%)                   |
| `18` | `NotAuthorized`                | Caller is not a member or admin                     |
| `19` | `OracleNotConfigured`          | No price oracle configured for this group           |
| `20` | `OracleUnavailable`            | Oracle returned no price for token                  |
| `21` | `OracleStale`                  | Oracle price exceeded `oracle_max_staleness`        |
| `22` | `CollateralSufficientForSlash` | Use `slash_defaulter` instead of evict/replace      |
| `23` | `InvalidOraclePrice`           | Oracle returned a non-positive price                |

### Events

| Topic                     | Data                         | Emitted when            |
| ------------------------- | ---------------------------- | ----------------------- |
| `(GroupCrtd, group_id)`   | `(admin, group_id)`          | Group created           |
| `(CollatDep, group_id)`   | `(member, amount)`                     | Collateral deposited         |
| `(Contrib, group_id)`     | `(member, cycle, amount)`              | Member contributes           |
| `(AllCtrb, group_id)`     | `(group_id, cycle)`                    | All members contributed      |
| `(Slashed, group_id)`     | `(defaulter, caller, amount, fee)`     | Defaulter collateral slashed |
| `(Evicted, group_id)`     | `(defaulter, caller, remaining_count)` | Defaulter evicted            |
| `(Replaced, group_id)`    | `(defaulter, replacement)`             | Defaulter replaced           |
| `(Payout, group_id)`      | `(recipient, cycle, amount)`           | Payout sent                  |
| `(CollatWdr, group_id)`   | `(member, amount)`                     | Collateral + yield withdrawn |
| `(Paused, group_id)`      | `group_id`                             | Group paused                 |
| `(Unpaused, group_id)`    | `group_id`                             | Group unpaused               |
| `(Refunded, group_id)`    | `(group_id, cycle)`                    | Cycle refunded               |

### Build and Deploy

```bash
# Build
cd contracts/rosca
stellar contract build

# Deploy to testnet
stellar contract deploy \
  --wasm target/wasm32v1-none/release/rosca.wasm \
  --source <YOUR_SECRET_KEY> \
  --network testnet
```

The command prints the contract ID — save it in `backend/.env` as `CONTRACT_ID`.

---

## 📡 API Reference

Base URL: `http://localhost:3000/api` · All amounts in **stroops** (1 XLM = 10,000,000 stroops)

| Method | Endpoint                 | Status  | Description                              |
| ------ | ------------------------ | ------- | ---------------------------------------- |
| `GET`  | `/health`                | ✅ Live | Server health check                      |
| `GET`  | `/api/groups`            | ✅ Live | List all groups (optional `?member=`)    |
| `POST` | `/api/groups/create`     | ✅ Live | Create group (multisig or non-custodial) |
| `POST` | `/api/groups/prepare`    | ✅ Live | Build unsigned XDR for wallet signing    |
| `POST` | `/api/groups/submit`     | ✅ Live | Submit wallet-signed XDR transaction     |
| `POST` | `/api/groups/:id/contribute` | ✅ Live | Submit member contribution           |
| `GET`  | `/api/groups/:id/status` | ✅ Live | Get full group state & transactions      |
| `POST` | `/api/groups/:id/payout` | ✅ Live | Trigger cycle payout                     |
| `GET`  | `/api/groups/:id/members`| ✅ Live | List group members & cycle status        |
| `POST` | `/api/groups/:id/members`      | ✅ Live | Add member before cycle 1 starts         |
| `POST` | `/api/groups/:id/pause`        | ✅ Live | Pause active group (admin only)          |
| `POST` | `/api/groups/:id/unpause`      | ✅ Live | Resume paused group (admin only)         |
| `POST` | `/api/groups/:id/refund`       | ✅ Live | Refund overdue cycle (member or admin)   |
| `GET`  | `/api/groups/:id/keeper-tasks` | ✅ Live | List payout/slash tasks for AI keepers   |
| `POST` | `/api/groups/sync-events`      | ✅ Live | Sync Soroban `getEvents` into store      |
| `POST` | `/api/groups/:id/anchor-url`   | ✅ Live | Request SEP-24 interactive anchor URL    |

Full docs with typed request/response bodies and curl examples: [docs/api.md](docs/api.md)

### Quick Examples

**Create a group**

```bash
curl -X POST http://localhost:3000/api/groups/create \
  -H "Content-Type: application/json" \
  -d '{
    "adminSecret": "SADMIN...",
    "members": ["GMEMBER1...", "GMEMBER2...", "GMEMBER3..."],
    "contributionAmount": 10000000,
    "cycleDurationDays": 7
  }'
```

**Contribute**

```bash
curl -X POST http://localhost:3000/api/groups/<id>/contribute \
  -H "Content-Type: application/json" \
  -d '{ "memberSecret": "SMEMBER...", "amount": 10000000 }'
```

---

## 🧪 Testing

```bash
# Backend — Jest with mocked Stellar SDK
cd backend && npm test

# Contract — Rust
cd contracts/rosca && cargo test
```

Current: **19+ passing backend tests** (5 suites), **12 passing Soroban contract tests**, and a live Testnet E2E script ([scripts/testnet-e2e.sh](scripts/testnet-e2e.sh)).

---

## 🚢 Deployment

### Live Testnet Deployment

| Property    | Value |
| ----------- | ----- |
| Network     | Stellar Testnet |
| Contract ID | `CAYMILJVBSRQF7MACKH2NB77WLGHU6CAZRJLHCTQNM2COUW6AN25DBJK` |
| Explorer    | [Stellar Expert](https://stellar.expert/explorer/testnet/contract/CAYMILJVBSRQF7MACKH2NB77WLGHU6CAZRJLHCTQNM2COUW6AN25DBJK) |
| Stellar Lab | [Open in Stellar Lab](https://lab.stellar.org/r/testnet/contract/CAYMILJVBSRQF7MACKH2NB77WLGHU6CAZRJLHCTQNM2COUW6AN25DBJK) |

See [CONTRIBUTING.md](CONTRIBUTING.md) for the full deploy walkthrough. Quick reference:

```bash
cd contracts/rosca
stellar contract build
stellar contract deploy \
  --wasm target/wasm32v1-none/release/rosca.wasm \
  --source <YOUR_SECRET_KEY> \
  --network testnet
```

For frontend deployment, run `npm run build` inside `/frontend` and deploy the `.next` output to Vercel or any Node-compatible host.

---

## 🤝 Contributing

Contributions are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md) for full setup, test, and deploy instructions.

### How to contribute

1. Fork the repo
2. Create a branch: `git checkout -b feature/your-feature`
3. Make your changes and write tests
4. Ensure everything passes: `npm test` / `cargo test`
5. Commit using [Conventional Commits](https://www.conventionalcommits.org/): `feat: add your feature`
6. Open a PR referencing the relevant issue: `Closes #42`

### Branch naming

| Type    | Pattern                     |
| ------- | --------------------------- |
| Feature | `feature/short-description` |
| Bug fix | `fix/short-description`     |
| Docs    | `docs/short-description`    |

[![Good First Issues](https://img.shields.io/github/issues/cybermax4200/stellar-rosca/good%20first%20issue)](https://github.com/cybermax4200/stellar-rosca/issues?q=is%3Aopen+is%3Aissue+label%3A%22good+first+issue%22)

---

## 🗺️ Roadmap

### Phase 1 — Smart Contract Core ✅

- [x] `create_group`, `contribute`, `trigger_payout`
- [x] Token escrow and multisig treasury
- [x] On-chain events

### Phase 2 — Backend API ✅

- [x] Group creation endpoint
- [x] Contribution endpoint with Stellar tx submission
- [x] Jest test suite with mocked SDK

### Phase 3 — Frontend Dashboard ✅

- [x] Group management UI
- [x] Contribution tracking and cycle progress
- [x] Wallet integration (Freighter + manual view mode)

### Phase 4 — Persistence

- [x] SQLite persistence (`node:sqlite` with JSON fallback) and Soroban event indexer
- [ ] Optional PostgreSQL / multi-region adapter for horizontal scaling
- [x] Transaction history and audit log

### Phase 5 — Mainnet

- [ ] Security audit
- [ ] Mainnet deployment
- [ ] Verifiable randomness for recipient queue (Pyth Entropy)

---

## ❓ FAQ

**What is a ROSCA?**
A group savings model where members contribute a fixed amount each cycle and one member receives the full pool, rotating until everyone has been paid out.

**Do I need to write code to use this?**
To run a group today you interact via the API or frontend. No Rust or Solidity knowledge needed.

**Which network is supported?**
Stellar testnet for development. Mainnet deployment is planned for Phase 5 after a security audit.

**What happens if a member doesn't contribute?**
The contract blocks `trigger_payout` until all members have contributed. Once `cycle_duration_days` has elapsed, any caller (or AI keeper) can call `slash_defaulter` to cover the missed contribution from the defaulter's collateral, `evict_defaulter` / `replace_defaulter` if their collateral is exhausted, or any member/admin can call `refund_cycle` to return current-cycle contributions from escrow.

**Why is the recipient queue not truly random?**
True randomness isn't available on-chain — every validator must reproduce the same result. The queue is shuffled using a deterministic LCG seeded from the ledger timestamp. A production deployment will use a verifiable randomness oracle.

**Where are group funds held?**
In the Soroban contract as escrow until `trigger_payout` is called. The multisig treasury account adds a second layer — no single member can move funds unilaterally.

---

## 📄 License

[MIT](LICENSE)
