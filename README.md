# stellar-rosca

[![Status](https://img.shields.io/badge/status-🚧%20In%20Development-yellow)](https://github.com/escelit/stellar-rosca)
[![License](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

**Decentralized savings circles on Stellar**

## Problem Statement

A Rotating Savings and Credit Association (ROSCA) is a group of individuals who agree to meet for a defined period in order to save and borrow together, a form of combined peer-to-peer banking and peer-to-peer lending. In many communities across Africa and Asia, ROSCAs (known as *Chamas*, *Susus*, or *Tontines*) are vital financial lifelines. However, traditional ROSCAs face challenges such as lack of transparency, physical security risks of carrying cash, and limited access for members who are geographically dispersed.

Digitizing ROSCAs on the Stellar network provides a trustless, transparent, and globally accessible framework. By leveraging Soroban smart contracts, we can automate the rotation logic, ensure funds are handled securely without a central intermediary, and provide users with a low-cost, high-speed financial tool that empowers their local communities.

## How It Works

1.  **Group Creation**: A user creates a new ROSCA circle, defining the contribution amount, frequency (e.g., weekly), and number of participants.
2.  **Joining the Circle**: Participants join the circle by depositing an initial collateral or first contribution into the smart contract.
3.  **Regular Contributions**: At each interval, all members deposit their fixed contribution amount into the pool.
4.  **Automated Payout**: The smart contract automatically selects a member (based on a predefined rotation or lottery) to receive the entire pool's "hand" for that period.
5.  **Cycle Progression**: The process repeats until every member in the circle has received a payout.
6.  **Trustless Settlement**: All transactions are settled on the Stellar ledger, providing an immutable record of participation and creditworthiness.

```mermaid
sequenceDiagram
    participant P1 as Participant 1
    participant P2 as Participant 2
    participant SC as Soroban Contract
    participant P3 as Participant 3

    Note over P1, P3: Cycle Start
    P1->>SC: Deposit Contribution
    P2->>SC: Deposit Contribution
    P3->>SC: Deposit Contribution
    
    Note right of SC: Logic: Select Payout Recipient
    SC-->>P1: Disburse Total Pool (Hand 1)
    
    Note over P1, P3: Next Interval
    P1->>SC: Deposit Contribution
    P2->>SC: Deposit Contribution
    P3->>SC: Deposit Contribution
    
    SC-->>P2: Disburse Total Pool (Hand 2)
    
    Note over P1, P3: Cycle repeats until all participants receive payout
```

## Planned Tech Stack

-   **Contracts**: Soroban (Rust)
-   **Backend**: Node.js + Stellar SDK
-   **Frontend**: Next.js + TailwindCSS
-   **Network**: Stellar Testnet → Mainnet

## Roadmap

-   **Phase 1: Smart Contract Core**: Implementation of group creation, contribution logic, and automated payout mechanisms using Soroban.
-   **Phase 2: Backend API + Stellar SDK Integration**: Building the middleware to monitor ledger events and provide a developer-friendly API.
-   **Phase 3: Frontend Dashboard**: A premium, responsive UI for users to manage their circles and track contributions.
-   **Phase 4: Mainnet Deployment + Audit**: Security auditing of contracts and official launch on the Stellar Mainnet.

## Contributing

Contributions welcome — see `CONTRIBUTING.md` (coming soon).
