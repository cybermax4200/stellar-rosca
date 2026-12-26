const {
  SorobanRpc,
  Contract,
  nativeToScVal,
  scValToNative,
  Address,
  TransactionBuilder,
  Networks,
} = require("@stellar/stellar-sdk");

const DEFAULT_SOROBAN_RPC_URL = "https://soroban-testnet.stellar.org";
const DEFAULT_FEE = "100000";

function getNetworkPassphrase() {
  return process.env.STELLAR_NETWORK === "mainnet"
    ? Networks.PUBLIC
    : Networks.TESTNET;
}

/**
 * Returns true when both CONTRACT_ID and SOROBAN_RPC_URL are configured.
 */
function isContractConfigured() {
  return Boolean(process.env.CONTRACT_ID && process.env.SOROBAN_RPC_URL);
}

/**
 * Returns a SorobanRpc.Server instance.
 */
function getSorobanServer() {
  const url = process.env.SOROBAN_RPC_URL || DEFAULT_SOROBAN_RPC_URL;
  return new SorobanRpc.Server(url);
}

function getContract() {
  if (!process.env.CONTRACT_ID) {
    throw new Error("CONTRACT_ID is not configured.");
  }
  return new Contract(process.env.CONTRACT_ID);
}

async function prepareContractCall(callerPublicKey, method, args) {
  const server = getSorobanServer();
  const account = await server.getAccount(callerPublicKey);
  const contract = getContract();
  const networkPassphrase = getNetworkPassphrase();

  const tx = new TransactionBuilder(account, {
    fee: DEFAULT_FEE,
    networkPassphrase,
  })
    .addOperation(contract.call(method, ...args))
    .setTimeout(300)
    .build();

  const prepared = await server.prepareTransaction(tx);
  return {
    xdr: prepared.toXDR(),
    networkPassphrase,
  };
}

/**
 * Builds and prepares an unsigned Soroban transaction for `create_group`.
 */
async function buildCreateGroupTx({
  adminPublicKey,
  tokenAddress,
  members,
  contributionAmount,
  cycleDurationDays,
  collateralAmount = 0,
  keeperFeeBps = 0,
  yieldVault = null,
  oracle = null,
  oracleMaxStaleness = 0,
}) {
  const args = [
    new Address(adminPublicKey).toScVal(),
    new Address(tokenAddress).toScVal(),
    nativeToScVal(
      members.map((m) => new Address(m)),
      { type: "vec" },
    ),
    nativeToScVal(BigInt(contributionAmount), { type: "i128" }),
    nativeToScVal(Number(cycleDurationDays), { type: "u32" }),
    nativeToScVal(BigInt(collateralAmount), { type: "i128" }),
    nativeToScVal(Number(keeperFeeBps), { type: "u32" }),
    yieldVault
      ? new Address(yieldVault).toScVal()
      : nativeToScVal(null, { type: "void" }),
    oracle
      ? new Address(oracle).toScVal()
      : nativeToScVal(null, { type: "void" }),
    nativeToScVal(BigInt(oracleMaxStaleness), { type: "u64" }),
  ];

  return prepareContractCall(adminPublicKey, "create_group", args);
}

/**
 * Builds and prepares an unsigned Soroban transaction for `deposit_collateral`.
 */
async function buildDepositCollateralTx({ contractGroupId, memberPublicKey }) {
  const args = [
    nativeToScVal(Number(contractGroupId), { type: "u32" }),
    new Address(memberPublicKey).toScVal(),
  ];
  return prepareContractCall(memberPublicKey, "deposit_collateral", args);
}

/**
 * Builds and prepares an unsigned Soroban transaction for `slash_defaulter`.
 */
async function buildSlashDefaulterTx({
  contractGroupId,
  callerPublicKey,
  defaulterPublicKey,
}) {
  const args = [
    nativeToScVal(Number(contractGroupId), { type: "u32" }),
    new Address(callerPublicKey).toScVal(),
    new Address(defaulterPublicKey).toScVal(),
  ];
  return prepareContractCall(callerPublicKey, "slash_defaulter", args);
}

/**
 * Builds and prepares an unsigned Soroban transaction for `evict_defaulter`.
 */
async function buildEvictDefaulterTx({
  contractGroupId,
  callerPublicKey,
  defaulterPublicKey,
}) {
  const args = [
    nativeToScVal(Number(contractGroupId), { type: "u32" }),
    new Address(callerPublicKey).toScVal(),
    new Address(defaulterPublicKey).toScVal(),
  ];
  return prepareContractCall(callerPublicKey, "evict_defaulter", args);
}

/**
 * Builds and prepares an unsigned Soroban transaction for `replace_defaulter`.
 */
async function buildReplaceDefaulterTx({
  contractGroupId,
  adminPublicKey,
  defaulterPublicKey,
  replacementPublicKey,
}) {
  const args = [
    nativeToScVal(Number(contractGroupId), { type: "u32" }),
    new Address(defaulterPublicKey).toScVal(),
    new Address(replacementPublicKey).toScVal(),
  ];
  return prepareContractCall(adminPublicKey, "replace_defaulter", args);
}

/**
 * Builds and prepares an unsigned Soroban transaction for `withdraw_collateral`.
 */
async function buildWithdrawCollateralTx({ contractGroupId, memberPublicKey }) {
  const args = [
    nativeToScVal(Number(contractGroupId), { type: "u32" }),
    new Address(memberPublicKey).toScVal(),
  ];
  return prepareContractCall(memberPublicKey, "withdraw_collateral", args);
}

/**
 * Builds and prepares an unsigned Soroban transaction for `contribute`.
 */
async function buildContributeTx({
  contractGroupId,
  memberPublicKey,
  amount,
}) {
  const args = [
    nativeToScVal(Number(contractGroupId), { type: "u32" }),
    new Address(memberPublicKey).toScVal(),
    nativeToScVal(BigInt(amount), { type: "i128" }),
  ];

  return prepareContractCall(memberPublicKey, "contribute", args);
}

/**
 * Builds and prepares an unsigned Soroban transaction for `trigger_payout`.
 */
async function buildTriggerPayoutTx({ contractGroupId, callerPublicKey }) {
  const args = [
    nativeToScVal(Number(contractGroupId), { type: "u32" }),
    new Address(callerPublicKey).toScVal(),
  ];
  return prepareContractCall(callerPublicKey, "trigger_payout", args);
}

/**
 * Builds and prepares an unsigned Soroban transaction for `pause_group`.
 */
async function buildPauseGroupTx({ contractGroupId, adminPublicKey }) {
  const args = [nativeToScVal(Number(contractGroupId), { type: "u32" })];
  return prepareContractCall(adminPublicKey, "pause_group", args);
}

/**
 * Builds and prepares an unsigned Soroban transaction for `unpause_group`.
 */
async function buildUnpauseGroupTx({ contractGroupId, adminPublicKey }) {
  const args = [nativeToScVal(Number(contractGroupId), { type: "u32" })];
  return prepareContractCall(adminPublicKey, "unpause_group", args);
}

/**
 * Builds and prepares an unsigned Soroban transaction for `refund_cycle`.
 */
async function buildRefundCycleTx({ contractGroupId, callerPublicKey, adminPublicKey }) {
  const caller = callerPublicKey || adminPublicKey;
  const args = [
    nativeToScVal(Number(contractGroupId), { type: "u32" }),
    new Address(caller).toScVal(),
  ];
  return prepareContractCall(caller, "refund_cycle", args);
}

/**
 * Submits a signed Soroban XDR transaction and polls until completion.
 */
async function submitSignedTx(signedXdr) {
  const server = getSorobanServer();
  const networkPassphrase = getNetworkPassphrase();
  const tx = TransactionBuilder.fromXDR(signedXdr, networkPassphrase);

  const sendResponse = await server.sendTransaction(tx);
  if (sendResponse.status === "ERROR") {
    throw new Error(
      `Soroban transaction rejected: ${JSON.stringify(sendResponse.errorResult || sendResponse)}`,
    );
  }

  const txHash = sendResponse.hash;
  let attempts = 0;
  const maxAttempts = 20;

  while (attempts < maxAttempts) {
    const result = await server.getTransaction(txHash);
    if (result.status === "SUCCESS") {
      let returnValue = null;
      if (result.returnValue) {
        returnValue = scValToNative(result.returnValue);
      }
      return {
        txHash,
        status: "SUCCESS",
        returnValue,
      };
    }
    if (result.status === "FAILED") {
      throw new Error(`Soroban transaction failed: ${txHash}`);
    }
    attempts += 1;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }

  throw new Error(`Soroban transaction timed out waiting for confirmation: ${txHash}`);
}

/**
 * Simulates a read-only call to `get_group_status`.
 */
async function readGroupStatusOnChain(contractGroupId, sourcePublicKey) {
  const server = getSorobanServer();
  const contract = getContract();
  const networkPassphrase = getNetworkPassphrase();
  const account = await server.getAccount(sourcePublicKey);

  const tx = new TransactionBuilder(account, {
    fee: DEFAULT_FEE,
    networkPassphrase,
  })
    .addOperation(
      contract.call(
        "get_group_status",
        nativeToScVal(Number(contractGroupId), { type: "u32" }),
      ),
    )
    .setTimeout(30)
    .build();

  const sim = await server.simulateTransaction(tx);
  if (SorobanRpc.Api.isSimulationError(sim)) {
    throw new Error(`Soroban simulation error: ${sim.error}`);
  }
  return sim.result && sim.result.retval
    ? scValToNative(sim.result.retval)
    : null;
}

/**
 * Simulates a read-only call to `get_current_recipient`.
 */
async function readCurrentRecipientOnChain(contractGroupId, sourcePublicKey) {
  const server = getSorobanServer();
  const contract = getContract();
  const networkPassphrase = getNetworkPassphrase();
  const account = await server.getAccount(sourcePublicKey);

  const tx = new TransactionBuilder(account, {
    fee: DEFAULT_FEE,
    networkPassphrase,
  })
    .addOperation(
      contract.call(
        "get_current_recipient",
        nativeToScVal(Number(contractGroupId), { type: "u32" }),
      ),
    )
    .setTimeout(30)
    .build();

  const sim = await server.simulateTransaction(tx);
  if (SorobanRpc.Api.isSimulationError(sim)) {
    throw new Error(`Soroban simulation error: ${sim.error}`);
  }
  return sim.result && sim.result.retval
    ? scValToNative(sim.result.retval)
    : null;
}

module.exports = {
  isContractConfigured,
  getSorobanServer,
  getNetworkPassphrase,
  buildCreateGroupTx,
  buildDepositCollateralTx,
  buildContributeTx,
  buildSlashDefaulterTx,
  buildEvictDefaulterTx,
  buildReplaceDefaulterTx,
  buildTriggerPayoutTx,
  buildWithdrawCollateralTx,
  buildPauseGroupTx,
  buildUnpauseGroupTx,
  buildRefundCycleTx,
  submitSignedTx,
  readGroupStatusOnChain,
  readCurrentRecipientOnChain,
};
