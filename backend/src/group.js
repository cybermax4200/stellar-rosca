const crypto = require("crypto");
const { Keypair, StrKey } = require("@stellar/stellar-sdk");
const { createMultisigAccount } = require("./stellar");
const soroban = require("./soroban");
const store = require("./store");

function validateGroupInputs(memberPublicKeys, contributionAmount, cycleDays) {
  if (!Array.isArray(memberPublicKeys) || memberPublicKeys.length < 2) {
    throw new Error("A group must have at least 2 members.");
  }
  for (const key of memberPublicKeys) {
    if (typeof key !== "string" || !StrKey.isValidEd25519PublicKey(key)) {
      throw new Error(`Invalid Stellar public key: ${key}`);
    }
  }
  const uniqueMembers = new Set(memberPublicKeys);
  if (uniqueMembers.size !== memberPublicKeys.length) {
    throw new Error("Duplicate member public keys are not allowed.");
  }
  if (typeof contributionAmount !== "number" || contributionAmount <= 0) {
    throw new Error("Contribution amount must be greater than zero.");
  }
  if (typeof cycleDays !== "number" || cycleDays <= 0) {
    throw new Error("Cycle duration must be greater than zero.");
  }
}

function shuffleQueue(memberPublicKeys) {
  const copy = [...memberPublicKeys];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function buildGroupRecord({
  adminPublicKey,
  memberPublicKeys,
  contributionAmount,
  cycleDays,
  collateralAmount = 0,
  keeperFeeBps = 0,
  assetCode = "XLM",
  tokenAddress = null,
  yieldVault = null,
  oracle = null,
  groupAccountPublicKey = null,
  contractGroupId = null,
  name = null,
}) {
  const now = Date.now();
  return {
    id: crypto.randomUUID(),
    name: name || null,
    admin: adminPublicKey,
    members: [...memberPublicKeys],
    contributionAmount,
    collateralAmount,
    keeperFeeBps,
    assetCode,
    tokenAddress,
    yieldVault,
    oracle,
    cycleDurationDays: cycleDays,
    currentCycle: 1,
    totalCycles: memberPublicKeys.length,
    recipientQueue: shuffleQueue(memberPublicKeys),
    groupAccountPublicKey,
    contractGroupId,
    contributions: {},
    receivedMembers: [],
    transactions: [],
    cycleStartedAt: now,
    createdAt: now,
    status: "active",
  };
}

/**
 * Creates a new ROSCA group using an admin secret key (direct mode).
 */
async function createGroup(
  adminSecret,
  memberPublicKeys,
  contributionAmount,
  cycleDays,
  options = {},
) {
  validateGroupInputs(memberPublicKeys, contributionAmount, cycleDays);

  const adminKeypair = Keypair.fromSecret(adminSecret);
  const adminPublicKey = adminKeypair.publicKey();

  // Simple majority threshold so one offline member cannot permanently freeze funds
  const threshold = Math.floor(memberPublicKeys.length / 2) + 1;
  const { groupAccountPublicKey } = await createMultisigAccount(
    adminKeypair,
    memberPublicKeys,
    threshold,
  );

  const group = buildGroupRecord({
    adminPublicKey,
    memberPublicKeys,
    contributionAmount,
    cycleDays,
    groupAccountPublicKey,
    contractGroupId: options.contractGroupId || null,
    name: options.name || null,
  });

  store.saveGroup(group);
  return group;
}

/**
 * Creates a ROSCA group record in non-custodial mode (adminPublicKey only, no secret).
 */
async function createGroupRecord({
  adminPublicKey,
  members,
  contributionAmount,
  cycleDurationDays,
  collateralAmount = 0,
  keeperFeeBps = 0,
  assetCode = "XLM",
  tokenAddress = null,
  yieldVault = null,
  oracle = null,
  contractGroupId = null,
  groupAccountPublicKey = null,
  name = null,
}) {
  if (!adminPublicKey || !StrKey.isValidEd25519PublicKey(adminPublicKey)) {
    throw new Error("Invalid adminPublicKey.");
  }
  validateGroupInputs(members, contributionAmount, cycleDurationDays);

  const group = buildGroupRecord({
    adminPublicKey,
    memberPublicKeys: members,
    contributionAmount,
    cycleDays: cycleDurationDays,
    collateralAmount,
    keeperFeeBps,
    assetCode,
    tokenAddress,
    yieldVault,
    oracle,
    groupAccountPublicKey,
    contractGroupId,
    name,
  });

  store.saveGroup(group);
  return group;
}

/**
 * Prepares an unsigned Soroban transaction XDR for creating a group on-chain.
 */
async function prepareCreateGroup({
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
  if (!adminPublicKey || !StrKey.isValidEd25519PublicKey(adminPublicKey)) {
    throw new Error("Invalid adminPublicKey.");
  }
  validateGroupInputs(members, contributionAmount, cycleDurationDays);

  if (!soroban.isContractConfigured()) {
    throw new Error("Soroban contract is not configured (missing CONTRACT_ID or SOROBAN_RPC_URL).");
  }

  const resolvedToken = tokenAddress || process.env.NATIVE_TOKEN_CONTRACT_ID;
  if (!resolvedToken) {
    throw new Error("tokenAddress or NATIVE_TOKEN_CONTRACT_ID is required.");
  }

  return soroban.buildCreateGroupTx({
    adminPublicKey,
    tokenAddress: resolvedToken,
    members,
    contributionAmount,
    cycleDurationDays,
    collateralAmount,
    keeperFeeBps,
    yieldVault,
    oracle,
    oracleMaxStaleness,
  });
}

/**
 * Lists all groups, optionally filtered by member or admin address.
 */
function listGroups(memberAddress) {
  if (memberAddress) {
    return store.listGroups(
      (g) => g.members.includes(memberAddress) || g.admin === memberAddress,
    );
  }
  return store.listGroups();
}

/**
 * Retrieves the full status of a specific ROSCA group.
 */
async function getGroupStatus(groupId) {
  const group = store.getGroup(groupId);
  if (!group) {
    throw new Error(`Group not found: ${groupId}`);
  }

  const cycleContributions = Array.isArray(group.contributions?.[group.currentCycle])
    ? group.contributions[group.currentCycle]
    : [];

  const allContributed =
    group.members.length > 0 &&
    group.members.every((m) => cycleContributions.includes(m));

  const nextPayoutMs = getCycleDeadlineMs(group);
  const cycleStartedAt = group.cycleStartedAt || group.createdAt;
  const isCycleOverdue =
    group.status !== "completed" && Date.now() >= nextPayoutMs;

  let onChainStatus = null;
  if (group.contractGroupId && soroban.isContractConfigured()) {
    try {
      onChainStatus = await soroban.readGroupStatusOnChain(
        group.contractGroupId,
        group.admin,
      );
    } catch {
      // Fallback to local state if RPC simulation is unavailable
    }
  }

  return {
    id: group.id,
    name: group.name || null,
    admin: group.admin,
    members: group.members,
    contributionAmount: group.contributionAmount,
    cycleDurationDays: group.cycleDurationDays,
    currentCycle: group.currentCycle,
    totalCycles: group.totalCycles || group.members.length,
    status: group.status,
    recipientQueue: group.recipientQueue,
    currentRecipient: group.recipientQueue[0] || null,
    contributedThisCycle: [...cycleContributions],
    allContributed,
    receivedMembers: Array.isArray(group.receivedMembers)
      ? [...group.receivedMembers]
      : [],
    nextPayoutDate: new Date(nextPayoutMs).toISOString().split("T")[0],
    cycleStartedAt,
    cycleDeadline: nextPayoutMs,
    isCycleOverdue,
    groupAccountPublicKey: group.groupAccountPublicKey || null,
    contractGroupId: group.contractGroupId || null,
    transactions: Array.isArray(group.transactions) ? [...group.transactions] : [],
    createdAt: group.createdAt,
    ...(onChainStatus ? { onChainStatus } : {}),
  };
}

/**
 * Lists all members of a group along with their cycle contribution and payout state.
 */
async function getGroupMembers(groupId) {
  const group = store.getGroup(groupId);
  if (!group) {
    throw new Error(`Group not found: ${groupId}`);
  }

  const cycleContributions = Array.isArray(group.contributions?.[group.currentCycle])
    ? group.contributions[group.currentCycle]
    : [];
  const received = Array.isArray(group.receivedMembers)
    ? group.receivedMembers
    : [];
  const currentRecipient = group.recipientQueue[0] || null;

  return {
    groupId: group.id,
    currentCycle: group.currentCycle,
    totalMembers: group.members.length,
    members: group.members.map((address) => ({
      address,
      hasContributed: cycleContributions.includes(address),
      hasReceived: received.includes(address),
      isCurrentRecipient: address === currentRecipient,
    })),
  };
}

/**
 * Adds a member to an existing ROSCA group before cycle 1 contributions begin.
 */
async function addMember(groupId, memberAddress) {
  const group = store.getGroup(groupId);
  if (!group) {
    throw new Error(`Group not found: ${groupId}`);
  }
  if (group.status !== "active") {
    throw new Error("Cannot add members to a non-active group.");
  }
  if (group.currentCycle !== 1) {
    throw new Error("Members can only be added during cycle 1 before contributions begin.");
  }
  const cycle1Contribs = group.contributions?.[1];
  if (Array.isArray(cycle1Contribs) && cycle1Contribs.length > 0) {
    throw new Error("Cannot add members after contributions have started.");
  }
  if (!memberAddress || !StrKey.isValidEd25519PublicKey(memberAddress)) {
    throw new Error(`Invalid Stellar public key: ${memberAddress}`);
  }
  if (group.members.includes(memberAddress)) {
    throw new Error(`Member ${memberAddress} is already in the group.`);
  }

  group.members.push(memberAddress);
  group.recipientQueue.push(memberAddress);
  group.totalCycles = group.members.length;
  store.saveGroup(group);

  return group;
}

function getCycleDeadlineMs(group) {
  return (
    (group.cycleStartedAt || group.createdAt) +
    group.cycleDurationDays * 86_400_000
  );
}

function resolveAdminPublicKey(options = {}) {
  if (options.adminSecret) {
    return Keypair.fromSecret(options.adminSecret).publicKey();
  }
  if (options.adminPublicKey) {
    if (!StrKey.isValidEd25519PublicKey(options.adminPublicKey)) {
      throw new Error("Invalid adminPublicKey.");
    }
    return options.adminPublicKey;
  }
  throw new Error("Admin authorization required (adminPublicKey or adminSecret).");
}

function assertAdmin(group, adminPublicKey) {
  if (adminPublicKey !== group.admin) {
    throw new Error("Only the group admin can perform this action.");
  }
}

async function resolveAdminTxOrPrepare(group, adminPublicKey, options, buildFn, offChainPrefix) {
  if (!options.signedXdr && group.contractGroupId && soroban.isContractConfigured()) {
    const prepared = await buildFn({
      contractGroupId: group.contractGroupId,
      adminPublicKey,
    });
    return { requiresSignature: true, ...prepared };
  }
  if (options.signedXdr && group.contractGroupId && soroban.isContractConfigured()) {
    const res = await soroban.submitSignedTx(options.signedXdr);
    return { txHash: res.txHash };
  }
  return { txHash: `${offChainPrefix}-${crypto.randomUUID()}` };
}

/**
 * Prepares an unsigned Soroban transaction XDR for `pause_group`.
 */
async function preparePauseGroup(groupId, adminPublicKey) {
  const group = store.getGroup(groupId);
  if (!group) throw new Error(`Group not found: ${groupId}`);
  const admin = resolveAdminPublicKey({ adminPublicKey });
  assertAdmin(group, admin);
  if (group.status === "completed") throw new Error("Group is already completed.");
  if (group.status === "paused") throw new Error("Group is already paused.");
  if (!group.contractGroupId || !soroban.isContractConfigured()) {
    throw new Error("Soroban contract is not configured for this group.");
  }
  return soroban.buildPauseGroupTx({
    contractGroupId: group.contractGroupId,
    adminPublicKey: admin,
  });
}

/**
 * Prepares an unsigned Soroban transaction XDR for `unpause_group`.
 */
async function prepareUnpauseGroup(groupId, adminPublicKey) {
  const group = store.getGroup(groupId);
  if (!group) throw new Error(`Group not found: ${groupId}`);
  const admin = resolveAdminPublicKey({ adminPublicKey });
  assertAdmin(group, admin);
  if (group.status !== "paused") throw new Error("Group is not paused.");
  if (!group.contractGroupId || !soroban.isContractConfigured()) {
    throw new Error("Soroban contract is not configured for this group.");
  }
  return soroban.buildUnpauseGroupTx({
    contractGroupId: group.contractGroupId,
    adminPublicKey: admin,
  });
}

/**
 * Prepares an unsigned Soroban transaction XDR for `refund_cycle`.
 */
async function prepareRefundCycle(groupId, adminPublicKey) {
  const group = store.getGroup(groupId);
  if (!group) throw new Error(`Group not found: ${groupId}`);
  const admin = resolveAdminPublicKey({ adminPublicKey });
  assertAdmin(group, admin);
  if (group.status === "completed") throw new Error("Group is already completed.");
  if (Date.now() < getCycleDeadlineMs(group)) {
    throw new Error("Cycle deadline has not passed yet.");
  }
  if (!group.contractGroupId || !soroban.isContractConfigured()) {
    throw new Error("Soroban contract is not configured for this group.");
  }
  return soroban.buildRefundCycleTx({
    contractGroupId: group.contractGroupId,
    adminPublicKey: admin,
  });
}

/**
 * Pauses an active ROSCA group (admin only).
 */
async function pauseGroup(groupId, options = {}) {
  const group = store.getGroup(groupId);
  if (!group) {
    throw new Error(`Group not found: ${groupId}`);
  }
  const adminPublicKey = resolveAdminPublicKey(options);
  assertAdmin(group, adminPublicKey);

  if (group.status === "completed") {
    throw new Error("Group is already completed.");
  }
  if (group.status === "paused") {
    throw new Error("Group is already paused.");
  }

  const txResult = await resolveAdminTxOrPrepare(
    group,
    adminPublicKey,
    options,
    soroban.buildPauseGroupTx,
    "pause",
  );
  if (txResult.requiresSignature) {
    return txResult;
  }

  group.status = "paused";
  store.saveGroup(group);
  store.recordTransaction(group.id, {
    type: "pause",
    cycle: group.currentCycle,
    admin: adminPublicKey,
    amount: 0,
    txHash: txResult.txHash,
  });

  return {
    success: true,
    txHash: txResult.txHash,
    groupStatus: {
      id: group.id,
      status: group.status,
      currentCycle: group.currentCycle,
    },
  };
}

/**
 * Resumes a paused ROSCA group (admin only) and resets the cycle timer.
 */
async function unpauseGroup(groupId, options = {}) {
  const group = store.getGroup(groupId);
  if (!group) {
    throw new Error(`Group not found: ${groupId}`);
  }
  const adminPublicKey = resolveAdminPublicKey(options);
  assertAdmin(group, adminPublicKey);

  if (group.status !== "paused") {
    throw new Error("Group is not paused.");
  }

  const txResult = await resolveAdminTxOrPrepare(
    group,
    adminPublicKey,
    options,
    soroban.buildUnpauseGroupTx,
    "unpause",
  );
  if (txResult.requiresSignature) {
    return txResult;
  }

  group.status = "active";
  group.cycleStartedAt = Date.now();
  store.saveGroup(group);
  store.recordTransaction(group.id, {
    type: "unpause",
    cycle: group.currentCycle,
    admin: adminPublicKey,
    amount: 0,
    txHash: txResult.txHash,
  });

  return {
    success: true,
    txHash: txResult.txHash,
    groupStatus: {
      id: group.id,
      status: group.status,
      currentCycle: group.currentCycle,
      cycleStartedAt: group.cycleStartedAt,
    },
  };
}

/**
 * Refunds all current-cycle contributions after the cycle deadline has elapsed.
 * Callable by any group member or the admin (matching the Soroban contract).
 */
async function refundCycle(groupId, options = {}) {
  const group = store.getGroup(groupId);
  if (!group) {
    throw new Error(`Group not found: ${groupId}`);
  }
  const callerPublicKey =
    options.callerPublicKey || resolveAdminPublicKey(options);
  const isMember =
    Array.isArray(group.members) && group.members.includes(callerPublicKey);
  if (callerPublicKey !== group.admin && !isMember) {
    throw new Error("Only group members or admin can refund an overdue cycle.");
  }

  if (group.status === "completed") {
    throw new Error("Group is already completed.");
  }

  const deadline = getCycleDeadlineMs(group);
  const now = options.now ?? Date.now();
  if (now < deadline) {
    throw new Error("Cycle deadline has not passed yet.");
  }

  const txResult = await resolveAdminTxOrPrepare(
    group,
    callerPublicKey,
    options,
    soroban.buildRefundCycleTx,
    "refund",
  );
  if (txResult.requiresSignature) {
    return txResult;
  }

  const refundedMembers = Array.isArray(group.contributions?.[group.currentCycle])
    ? [...group.contributions[group.currentCycle]]
    : [];

  if (!group.contributions) {
    group.contributions = {};
  }
  group.contributions[group.currentCycle] = [];
  group.cycleStartedAt = now;
  store.saveGroup(group);

  const refundedAmount = refundedMembers.length * group.contributionAmount;
  store.recordTransaction(group.id, {
    type: "refund",
    cycle: group.currentCycle,
    caller: callerPublicKey,
    refundedMembers,
    amount: refundedAmount,
    txHash: txResult.txHash,
  });

  return {
    success: true,
    txHash: txResult.txHash,
    cycle: group.currentCycle,
    refundedMembers,
    refundedAmount,
    groupStatus: {
      id: group.id,
      status: group.status,
      currentCycle: group.currentCycle,
      cycleStartedAt: group.cycleStartedAt,
    },
  };
}

/**
 * Returns machine-readable keeper tasks for autonomous AI agents / Stellar CLI keepers.
 */
function getKeeperTasks(groupId) {
  const group = store.getGroup(groupId);
  if (!group) {
    throw new Error(`Group not found: ${groupId}`);
  }

  const cycleContributions = Array.isArray(group.contributions?.[group.currentCycle])
    ? group.contributions[group.currentCycle]
    : [];
  const deadlineMs = getCycleDeadlineMs(group);
  const isOverdue = group.status === "active" && Date.now() >= deadlineMs;
  const allContributed =
    group.members.length > 0 &&
    group.members.every((m) => cycleContributions.includes(m));
  const keeperFeeBps = group.keeperFeeBps || 0;
  const tasks = [];

  if (group.status === "active" && allContributed) {
    const pot = group.contributionAmount * group.members.length;
    tasks.push({
      action: "payout",
      contractMethod: "trigger_payout",
      groupId: group.id,
      contractGroupId: group.contractGroupId || null,
      estimatedReward: Math.floor((pot * keeperFeeBps) / 10_000),
      assetCode: group.assetCode || "XLM",
    });
  }

  if (isOverdue && !allContributed) {
    const defaulters = group.members.filter((m) => !cycleContributions.includes(m));
    for (const defaulter of defaulters) {
      tasks.push({
        action: "slash_defaulter",
        contractMethod: "slash_defaulter",
        groupId: group.id,
        contractGroupId: group.contractGroupId || null,
        defaulterPublicKey: defaulter,
        estimatedReward: Math.floor(
          (group.contributionAmount * keeperFeeBps) / 10_000,
        ),
        assetCode: group.assetCode || "XLM",
      });
    }
  }

  return {
    groupId: group.id,
    contractGroupId: group.contractGroupId || null,
    status: group.status,
    currentCycle: group.currentCycle,
    isOverdue,
    keeperFeeBps,
    tasks,
  };
}

module.exports = {
  createGroup,
  createGroupRecord,
  prepareCreateGroup,
  listGroups,
  getGroupStatus,
  getGroupMembers,
  getKeeperTasks,
  addMember,
  pauseGroup,
  unpauseGroup,
  refundCycle,
  preparePauseGroup,
  prepareUnpauseGroup,
  prepareRefundCycle,
  store,
};
