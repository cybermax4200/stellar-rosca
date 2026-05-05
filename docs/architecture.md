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
- **Frontend**: (Planned) React/Angular/Vue

## Group Creation Flow

The following steps occur when a new ROSCA group is created:

1. **User Request**: The user submits admin credentials, a list of member public keys, contribution amounts, and cycle duration to the `/api/groups/create` endpoint.
2. **Validation**: The backend validates the input (e.g., minimum 2 members, positive contribution amount).
3. **Treasury Generation**: The backend generates a new Stellar keypair to serve as the group's multisig treasury.
4. **Funding**: The backend uses Friendbot (on testnet) to fund the newly created treasury account with initial XLM.
5. **Multisig Configuration**: A transaction is built and submitted to Stellar to:
   - Add all group members as signers with weight 1.
   - Set the master weight to 1.
   - Set thresholds (typically majority for payouts).
6. **State Persistence**: The group details (metadata, treasury public key, shuffled recipient queue) are stored in the backend.
7. **Response**: The backend returns the full group object to the user.

## Data Flow

- **Metadata**: Group configurations (names, members, cycles) are stored in the backend database.
- **Funds**: All member contributions are held in the group-specific multisig treasury account on the Stellar network.
- **Logic**: While basic orchestration happens in the backend, core security and payouts will be managed by Soroban smart contracts (in progress).
