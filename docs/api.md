# API Reference

Base URL: `http://localhost:3000/api`

All request and response bodies are JSON. All amounts are in **stroops** (1 XLM = 10,000,000 stroops).

---

## GET /health

Health check. Confirms the server is running and shows the configured Stellar network.

**Response `200`**

```json
{
  "status": "ok",
  "network": "testnet"
}
```

**curl**

```bash
curl http://localhost:3000/health
```

---

## GET /groups

Lists all ROSCA groups, optionally filtered by a member or admin public key (`?member=G...`).

**Response `200`**

```json
{
  "groups": [ ... ]
}
```

---

## POST /groups/prepare

Builds an unsigned Stellar/Soroban XDR transaction for client-side signing with Freighter.

**Request body**

`action`: `"create" | "deposit_collateral" | "contribute" | "slash_defaulter" | "evict_defaulter" | "payout" | "withdraw_collateral" | "pause" | "unpause" | "refund"` plus action-specific parameters (`groupId`, `memberPublicKey`, `defaulterPublicKey`, `amount`, `callerPublicKey`, `adminPublicKey`, etc.).

**Response `200`**

```json
{
  "xdr": "AAAA...",
  "networkPassphrase": "Test SDF Network ; September 2015"
}
```

---

## POST /groups/submit

Submits a wallet-signed XDR transaction to Soroban/Horizon and updates backend state for `action`: `"create" | "contribute" | "payout" | "pause" | "unpause" | "refund"`.

---

## GET /groups/:id/keeper-tasks

Returns machine-readable keeper tasks (`payout` and overdue `slash_defaulter` opportunities) with estimated `keeperFeeBps` rewards for autonomous AI agents / Stellar CLI keepers.

**Response `200`**

```json
{
  "groupId": "a1b2c3d4-...",
  "contractGroupId": 1,
  "status": "active",
  "currentCycle": 1,
  "isOverdue": true,
  "keeperFeeBps": 100,
  "tasks": [
    {
      "action": "slash_defaulter",
      "contractMethod": "slash_defaulter",
      "groupId": "a1b2c3d4-...",
      "contractGroupId": 1,
      "defaulterPublicKey": "GMEMBER2...",
      "estimatedReward": 100000,
      "assetCode": "USDC"
    }
  ]
}
```

---

## POST /groups/sync-events

Polls Soroban RPC `getEvents` for the configured `CONTRACT_ID` and reconciles on-chain `Paused`, `Unpaused`, and `Contrib` events into the backend store.

---

## POST /groups/:id/anchor-url

Requests a SEP-24 interactive deposit or withdraw URL from a Stellar Anchor (`stellar.toml` discovery) for fiat on/off-ramps (`USDC`, `USDT0`, `EURC`, etc.).

**Request body**: `{ "type": "deposit" | "withdraw", "account": "G...", "assetCode": "USDC", "amount": "50" }`

---

## POST /groups/create

Creates a new ROSCA group and provisions a multisig treasury account on Stellar.

**Request body**

| Field                | Type     | Required | Description                                        |
| -------------------- | -------- | -------- | -------------------------------------------------- |
| `adminSecret`        | string   | yes      | Secret key of the group admin                      |
| `members`            | string[] | yes      | Array of member public keys (min 2)                |
| `contributionAmount` | number   | yes      | Amount each member contributes per cycle (stroops) |
| `cycleDurationDays`  | number   | yes      | Length of each cycle in days                       |

```json
{
  "adminSecret": "SADMIN...",
  "members": ["GMEMBER1...", "GMEMBER2...", "GMEMBER3..."],
  "contributionAmount": 10000000,
  "cycleDurationDays": 7
}
```

**Response `201`**

| Field                   | Type     | Description                        |
| ----------------------- | -------- | ---------------------------------- |
| `id`                    | string   | UUID of the group                  |
| `admin`                 | string   | Admin public key                   |
| `members`               | string[] | Member public keys                 |
| `contributionAmount`    | number   | Per-member contribution (stroops)  |
| `cycleDurationDays`     | number   | Cycle length in days               |
| `currentCycle`          | number   | Current cycle number (starts at 1) |
| `recipientQueue`        | string[] | Shuffled payout order              |
| `groupAccountPublicKey` | string   | Treasury account public key        |
| `status`                | string   | `"active"`                         |
| `createdAt`             | number   | Unix timestamp (ms)                |

```json
{
  "id": "a1b2c3d4-...",
  "admin": "GADMIN...",
  "members": ["GMEMBER1...", "GMEMBER2...", "GMEMBER3..."],
  "contributionAmount": 10000000,
  "cycleDurationDays": 7,
  "currentCycle": 1,
  "recipientQueue": ["GMEMBER2...", "GMEMBER1...", "GMEMBER3..."],
  "groupAccountPublicKey": "GTREASURY...",
  "status": "active",
  "createdAt": 1715000000000
}
```

**curl**

```bash
curl -X POST http://localhost:3000/api/groups/create \
  -H "Content-Type: application/json" \
  -d '{
    "adminSecret": "SADMIN...",
    "members": ["GMEMBER1...", "GMEMBER2..."],
    "contributionAmount": 10000000,
    "cycleDurationDays": 7
  }'
```

**Errors**

| Status | Condition                          |
| ------ | ---------------------------------- |
| `400`  | Missing required fields            |
| `400`  | `members` has fewer than 2 entries |
| `500`  | Stellar treasury creation failed   |

---

## POST /groups/:id/contribute

Records a contribution from a member for the current cycle. Builds and submits a Stellar payment from the member's account to the group treasury.

**Path params**

| Param | Type   | Description |
| ----- | ------ | ----------- |
| `id`  | string | Group UUID  |

**Request body**

| Field          | Type   | Required | Description                           |
| -------------- | ------ | -------- | ------------------------------------- |
| `memberSecret` | string | yes      | Secret key of the contributing member |
| `amount`       | number | yes      | Contribution amount in stroops        |

```json
{
  "memberSecret": "SMEMBER...",
  "amount": 10000000
}
```

**Response `200`**

| Field                              | Type     | Description                                     |
| ---------------------------------- | -------- | ----------------------------------------------- |
| `success`                          | boolean  | `true`                                          |
| `txHash`                           | string   | Stellar transaction hash                        |
| `groupStatus.id`                   | string   | Group UUID                                      |
| `groupStatus.currentCycle`         | number   | Current cycle number                            |
| `groupStatus.status`               | string   | Group status (`"active"` / `"completed"`)       |
| `groupStatus.allContributed`       | boolean  | Whether all members have contributed this cycle |
| `groupStatus.contributedThisCycle` | string[] | Public keys that have contributed               |
| `groupStatus.totalMembers`         | number   | Total number of members                         |

```json
{
  "success": true,
  "txHash": "a3f9c2...",
  "groupStatus": {
    "id": "a1b2c3d4-...",
    "currentCycle": 1,
    "status": "active",
    "allContributed": false,
    "contributedThisCycle": ["GMEMBER1..."],
    "totalMembers": 3
  }
}
```

**curl**

```bash
curl -X POST http://localhost:3000/api/groups/a1b2c3d4-.../contribute \
  -H "Content-Type: application/json" \
  -d '{
    "memberSecret": "SMEMBER...",
    "amount": 10000000
  }'
```

**Errors**

| Status | Condition                                                |
| ------ | -------------------------------------------------------- |
| `400`  | Missing `memberSecret` or `amount`                       |
| `400`  | `amount` is not a positive number                        |
| `403`  | Member is not part of the group                          |
| `404`  | Group not found                                          |
| `500`  | Stellar transaction failed or member already contributed |

---

## GET /groups/:id/status

Returns the current state of a group, including `currentRecipient`, `contributedThisCycle`, `allContributed`, `nextPayoutDate`, `cycleStartedAt`, `cycleDeadline`, `isCycleOverdue`, and `transactions`.

**Path params**

| Param | Type   | Description |
| ----- | ------ | ----------- |
| `id`  | string | Group UUID  |

**Errors**

| Status | Condition       |
| ------ | --------------- |
| `404`  | Group not found |

---

## POST /groups/:id/payout

Triggers the payout for the current cycle to the next recipient in the queue once all members have contributed, advances `currentCycle`, and marks the group `"completed"` after the final cycle.

**Path params**

| Param | Type   | Description |
| ----- | ------ | ----------- |
| `id`  | string | Group UUID  |

**Errors**

| Status | Condition                                   |
| ------ | ------------------------------------------- |
| `400`  | Not all members contributed / not active    |
| `404`  | Group not found                             |

---

## GET /groups/:id/members

Lists all members of a group along with `hasContributed`, `hasReceived`, and `isCurrentRecipient` flags.

**Path params**

| Param | Type   | Description |
| ----- | ------ | ----------- |
| `id`  | string | Group UUID  |

---

## POST /groups/:id/members

Adds a new member public key (`{ "memberAddress": "G..." }`) to an active group during cycle 1 before any contributions have been made.

---

## POST /groups/:id/pause

Pauses an active group (admin only).

**Request body**

| Field            | Type   | Required | Description                                        |
| ---------------- | ------ | -------- | -------------------------------------------------- |
| `adminPublicKey` | string | yes*     | Admin public key (*or `adminSecret`)               |
| `signedXdr`      | string | no       | Signed Soroban XDR (when using on-chain contract)  |

**Errors**

| Status | Condition                      |
| ------ | ------------------------------ |
| `400`  | Group is already completed     |
| `403`  | Caller is not the group admin  |
| `404`  | Group not found                |
| `409`  | Group is already paused        |

---

## POST /groups/:id/unpause

Resumes a paused group and resets `cycleStartedAt` (admin only).

**Request body**

| Field            | Type   | Required | Description                                        |
| ---------------- | ------ | -------- | -------------------------------------------------- |
| `adminPublicKey` | string | yes*     | Admin public key (*or `adminSecret`)               |
| `signedXdr`      | string | no       | Signed Soroban XDR (when using on-chain contract)  |

**Errors**

| Status | Condition                      |
| ------ | ------------------------------ |
| `400`  | Group is not paused            |
| `403`  | Caller is not the group admin  |
| `404`  | Group not found                |

---

## POST /groups/:id/refund

Refunds all current-cycle contributions and resets the cycle timer once `cycleDeadline` has passed (admin only).

**Request body**

| Field            | Type   | Required | Description                                        |
| ---------------- | ------ | -------- | -------------------------------------------------- |
| `adminPublicKey` | string | yes*     | Admin public key (*or `adminSecret`)               |
| `signedXdr`      | string | no       | Signed Soroban XDR (when using on-chain contract)  |

**Response `200`**

Returns `success`, `txHash`, `cycle`, `refundedMembers`, `refundedAmount`, and `groupStatus`.

**Errors**

| Status | Condition                                  |
| ------ | ------------------------------------------ |
| `400`  | Cycle deadline not passed / already completed |
| `403`  | Caller is not the group admin              |
| `404`  | Group not found                            |
