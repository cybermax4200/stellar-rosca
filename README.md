# Stellar ROSCA

[![Status](https://img.shields.io/badge/status-🚧%20In%20Development-yellow)](https://github.com/cybermax4200/stellar-rosca)
[![License](https://img.shields.io/badge/license-MIT-blue)](LICENSE)
[![Node](https://img.shields.io/badge/node-18%2B-brightgreen)](https://nodejs.org/)
[![Rust](https://img.shields.io/badge/rust-stable-orange)](https://rustup.rs/)
[![Good First Issues](https://img.shields.io/github/issues/cybermax4200/stellar-rosca/good%20first%20issue)](https://github.com/cybermax4200/stellar-rosca/issues?q=is%3Aopen+is%3Aissue+label%3A%22good+first+issue%22)

**Decentralized savings circles (ROSCAs) built on Stellar and Soroban.**

---

## What is a ROSCA?

A Rotating Savings and Credit Association (ROSCA) is a group savings model where members contribute a fixed amount each cycle, and one member receives the entire pool — rotating until everyone has received a payout. Known as _Chamas_ in Kenya, _Susus_ in West Africa, and _Tontines_ across the diaspora, ROSCAs are a vital financial tool for millions of people worldwide.

Traditional ROSCAs rely on trust and physical proximity. This project puts the logic on-chain: contributions are enforced by a Soroban smart contract, funds are held in a multisig treasury, and the payout rotation is transparent and tamper-resistant.

---

## How It Works

```
1. Admin creates a group  →  defines members, contribution amount, cycle length
2. Members contribute     →  each member sends their fixed amount to the contract
3. Payout triggers        →  the full pool is sent to the next recipient in the queue
4. Cycle repeats          →  until every member has received exactly one payout
```

```mermaid
sequenceDiagram
    participant M1 as Member 1
    participant M2 as Member 2
    participant M3 as Member 3
    participant SC as Soroban Contract

    Note over M1,M3: Cycle 1 — all members contribute
    M1->>SC: contribute()
    M2->>SC: contribute()
    M3->>SC: contribute()
    Note right of SC: All contributed — trigger_payout()
    SC-->>M2: Full pool disbursed (recipient from queue)

    Note over M1,M3: Cycle 2 — contributions reset
    M1->>SC: contribute()
    M2->>SC: contribute()
    M3->>SC: contribute()
    SC-->>M3: Full pool disbursed

    Note over M1,M3: Cycle 3 — final cycle
    M1->>SC: contribute()
    M2->>SC: contribute()
    M3->>SC: contribute()
    SC-->>M1: Full pool disbursed
    Note right of SC: status set to Completed
```

---

## Project Structure

```
stellar-rosca/
├── contracts/
│   └── rosca/              # Soroban smart contract (Rust)
│       └── src/lib.rs      # create_group, contribute, trigger_payout, ...
├── backend/
│   └── src/
│       ├── index.js        # Express server entry point
│       ├── group.js        # Group creation logic
│       ├── contribution.js # Contribution recording + Stellar tx submission
│       ├── stellar.js      # Horizon client, multisig account helpers
│       └── routes/
│           └── groups.js   # REST API routes
├── frontend/               # Next.js + TailwindCSS dashboard (in progress)
├── docs/
│   ├── architecture.md     # System design, contract layout, security model
│   └── api.md              # Full API reference
└── CONTRIBUTING.md
```

---

## Tech Stack

| Layer          | Technology                                  |
| -------------- | ------------------------------------------- |
| Smart contract | Rust, Soroban SDK 20                        |
| Backend        | Node.js 18, Express, `@stellar/stellar-sdk` |
| Frontend       | Next.js 14, React 18, TailwindCSS           |
| Network        | Stellar Testnet to Mainnet                  |

---

## Quick Start

Prerequisites: [Node.js 18+](https://nodejs.org/), [Rust](https://rustup.rs/), [Stellar CLI](https://developers.stellar.org/docs/tools/developer-tools/cli/stellar-cli)

```bash
# 1. Clone and configure
git clone https://github.com/cybermax4200/stellar-rosca.git
cd stellar-rosca
cp backend/.env.example backend/.env
```

```bash
# 2. Install dependencies
cd backend && npm install && cd ../frontend && npm install && cd ..

# 3. Start the backend
cd backend && npm run dev
```

Confirm it's running:

```bash
curl http://localhost:3000/health
# { "status": "ok", "network": "testnet" }
```

---

## API

Base URL: `http://localhost:3000/api`

| Method | Endpoint                 | Status | Description                          |
| ------ | ------------------------ | ------ | ------------------------------------ |
| `POST` | `/groups/create`         | Live   | Create a group and multisig treasury |
| `POST` | `/groups/:id/contribute` | Live   | Submit a member contribution         |
| `GET`  | `/groups/:id/status`     | Stub   | Get group state                      |
| `POST` | `/groups/:id/payout`     | Stub   | Trigger cycle payout                 |
| `GET`  | `/groups/:id/members`    | Stub   | List group members                   |

Full request/response docs with curl examples: [docs/api.md](docs/api.md)

### Create a group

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

### Contribute

```bash
curl -X POST http://localhost:3000/api/groups/<group-id>/contribute \
  -H "Content-Type: application/json" \
  -d '{
    "memberSecret": "SMEMBER...",
    "amount": 10000000
  }'
```

> Amounts are in **stroops** — 1 XLM = 10,000,000 stroops.

---

## Smart Contract

The `rosca` Soroban contract is the on-chain source of truth. It handles authorization, token escrow, and payout logic.

| Function                | Auth   | Description                                                |
| ----------------------- | ------ | ---------------------------------------------------------- |
| `create_group`          | admin  | Creates group, shuffles recipient queue, emits event       |
| `contribute`            | member | Transfers tokens to escrow, tracks per-cycle contributions |
| `trigger_payout`        | none   | Verifies all contributed, pays out pot, advances cycle     |
| `get_current_recipient` | none   | Returns next recipient address                             |
| `get_group_status`      | none   | Returns full group state                                   |

**Build and deploy**

```bash
cd contracts/rosca
stellar contract build

stellar contract deploy \
  --wasm target/wasm32v1-none/release/rosca.wasm \
  --source <YOUR_SECRET_KEY> \
  --network testnet
```

---

## Running Tests

```bash
# Backend — Jest with mocked Stellar SDK
cd backend && npm test

# Contract — Rust
cd contracts/rosca && cargo test
```

---

## Roadmap

- [x] Phase 1 — Soroban contract core (`create_group`, `contribute`, `trigger_payout`)
- [x] Phase 2 — Backend API and Stellar SDK integration
- [ ] Phase 3 — Frontend dashboard (group management, contribution tracking)
- [ ] Phase 4 — Persistent database (replace in-memory store)
- [ ] Phase 5 — Mainnet deployment and security audit

---

## Docs

- [Architecture](docs/architecture.md) — system design, contract internals, sequence diagram, security model
- [API Reference](docs/api.md) — all endpoints, typed request/response bodies, curl examples

---

## Contributing

Contributions are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md) for full setup instructions, how to run tests, how to deploy the contract to testnet, and PR guidelines.

- Branch naming: `feature/`, `fix/`, or `docs/` prefix
- Commits: [Conventional Commits](https://www.conventionalcommits.org/) (`feat:`, `fix:`, `docs:`, `test:`)
- Every PR needs a test and a linked issue

---

## License

[MIT](LICENSE)
