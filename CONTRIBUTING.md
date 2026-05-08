# Contributing to Stellar ROSCA

Thanks for your interest in contributing. Here's everything you need to get up and running.

## Prerequisites

- [Node.js 18+](https://nodejs.org/)
- [Rust](https://rustup.rs/) (stable toolchain)
- [Soroban CLI](https://developers.stellar.org/docs/tools/developer-tools/cli/stellar-cli)

```bash
# Install Soroban CLI via cargo
cargo install --locked stellar-cli --features opt
```

## Setup

```bash
# 1. Clone the repo
git clone https://github.com/your-org/stellar-rosca.git
cd stellar-rosca

# 2. Install backend dependencies
cd backend && npm install && cd ..

# 3. Install frontend dependencies
cd frontend && npm install && cd ..

# 4. Configure environment variables
cp .env.example .env
cp backend/.env.example backend/.env
# Edit backend/.env and set STELLAR_NETWORK, HORIZON_URL, etc.
```

## Running locally

```bash
# Backend (from /backend)
npm run dev

# Frontend (from /frontend)
npm run dev
```

## Running contract tests

```bash
cd contracts/rosca
cargo test
```

## Running backend tests

```bash
cd backend
npm test
```

## Deploying the contract to testnet

```bash
# Build the contract
cd contracts/rosca
soroban contract build

# Deploy to testnet (requires a funded account)
soroban contract deploy \
  --wasm target/wasm32-unknown-unknown/release/rosca.wasm \
  --source <YOUR_SECRET_KEY> \
  --network testnet
```

The command prints the deployed contract ID — save it in your `.env` as `ROSCA_CONTRACT_ID`.

## Pull request guidelines

### Branch naming

| Type          | Pattern                     |
| ------------- | --------------------------- |
| New feature   | `feature/short-description` |
| Bug fix       | `fix/short-description`     |
| Documentation | `docs/short-description`    |

### Commit style

Use [Conventional Commits](https://www.conventionalcommits.org/):

```
feat: add payout trigger endpoint
fix: handle missing group in contribution flow
docs: update setup instructions
test: add contribution edge-case tests
```

### Before opening a PR

1. Every PR must include at least one test covering the change.
2. All existing tests must pass (`npm test` / `cargo test`).
3. Reference the GitHub issue your PR addresses: `Closes #42`.
4. Keep PRs focused — one logical change per PR.
