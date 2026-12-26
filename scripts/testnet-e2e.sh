#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WASM_PATH="$ROOT_DIR/contracts/rosca/target/wasm32v1-none/release/rosca.wasm"

if [[ ! -f "$WASM_PATH" ]]; then
  echo "Building Soroban contract WASM..."
  (cd "$ROOT_DIR/contracts/rosca" && stellar contract build)
fi

echo "==> 1. Generating & funding Testnet accounts..."
for KEY_NAME in rosca-admin rosca-m1 rosca-m2; do
  if ! stellar keys address "$KEY_NAME" >/dev/null 2>&1; then
    stellar keys generate "$KEY_NAME" --network testnet --fund
  else
    stellar keys fund "$KEY_NAME" --network testnet >/dev/null 2>&1 || true
  fi
done

ADMIN_ADDR=$(stellar keys address rosca-admin)
M1_ADDR=$(stellar keys address rosca-m1)
M2_ADDR=$(stellar keys address rosca-m2)
echo "Admin: $ADMIN_ADDR"
echo "M1:    $M1_ADDR"
echo "M2:    $M2_ADDR"

echo "==> 2. Resolving native XLM SAC & deploying ROSCA contract to Testnet..."
XLM_SAC=$(stellar contract id asset --asset native --network testnet)
CONTRACT_ID=$(stellar contract deploy --wasm "$WASM_PATH" --source-account rosca-admin --network testnet)
echo "XLM SAC:     $XLM_SAC"
echo "CONTRACT_ID: $CONTRACT_ID"

echo "==> 3. Creating ROSCA group on Testnet..."
GROUP_ID=$(stellar contract invoke \
  --id "$CONTRACT_ID" \
  --source-account rosca-admin \
  --network testnet \
  -- \
  create_group \
  --admin "$ADMIN_ADDR" \
  --token "$XLM_SAC" \
  --members "[\"$M1_ADDR\", \"$M2_ADDR\"]" \
  --contribution_amount 100000000 \
  --cycle_duration_days 7 \
  --collateral_amount 100000000 \
  --keeper_fee_bps 100 \
  --oracle_max_staleness 0)
echo "Created Group ID: $GROUP_ID"

echo "==> 4. Depositing collateral for M1 and M2..."
stellar contract invoke --id "$CONTRACT_ID" --source-account rosca-m1 --network testnet -- \
  deposit_collateral --group_id "$GROUP_ID" --member "$M1_ADDR" >/dev/null
stellar contract invoke --id "$CONTRACT_ID" --source-account rosca-m2 --network testnet -- \
  deposit_collateral --group_id "$GROUP_ID" --member "$M2_ADDR" >/dev/null

for CYCLE in 1 2; do
  echo "==> 5. Running Cycle $CYCLE contributions + payout..."
  stellar contract invoke --id "$CONTRACT_ID" --source-account rosca-m1 --network testnet -- \
    contribute --group_id "$GROUP_ID" --member "$M1_ADDR" --amount 100000000 >/dev/null
  stellar contract invoke --id "$CONTRACT_ID" --source-account rosca-m2 --network testnet -- \
    contribute --group_id "$GROUP_ID" --member "$M2_ADDR" --amount 100000000 >/dev/null
  stellar contract invoke --id "$CONTRACT_ID" --source-account rosca-admin --network testnet -- \
    trigger_payout --group_id "$GROUP_ID" --caller "$ADMIN_ADDR" >/dev/null
done

echo "==> 6. Withdrawing collateral & verifying final state..."
W1=$(stellar contract invoke --id "$CONTRACT_ID" --source-account rosca-m1 --network testnet -- \
  withdraw_collateral --group_id "$GROUP_ID" --member "$M1_ADDR")
W2=$(stellar contract invoke --id "$CONTRACT_ID" --source-account rosca-m2 --network testnet -- \
  withdraw_collateral --group_id "$GROUP_ID" --member "$M2_ADDR")
echo "Withdrawn collateral: M1=$W1, M2=$W2"

STATUS=$(stellar contract invoke --id "$CONTRACT_ID" --source-account rosca-admin --network testnet -- \
  get_group_status --group_id "$GROUP_ID")
echo "Final Group Status: $STATUS"

REP=$(stellar contract invoke --id "$CONTRACT_ID" --source-account rosca-admin --network testnet -- \
  get_member_reputation --member "$M1_ADDR")
echo "M1 Reputation: $REP"

echo "==> 7. Testing SEP-24 Anchor discovery against testanchor.stellar.org..."
node -e "
const { discoverSep24Server } = require('$ROOT_DIR/backend/src/anchor');
discoverSep24Server('testanchor.stellar.org')
  .then((url) => console.log('SEP-24 Server:', url))
  .catch((err) => { console.error(err); process.exit(1); });
"

echo "✅ Live Stellar Testnet E2E verification passed!"
