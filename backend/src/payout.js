const crypto = require("crypto");
const { checkAllContributed } = require("./contribution");
const soroban = require("./soroban");
const { submitHorizonSignedXdr } = require("./stellar");
const store = require("./store");

function validatePayoutPreconditions(group, groupId) {
  if (!group) {
    throw new Error(`Group not found: ${groupId}`);
  }
  if (group.status !== "active") {
    throw new Error(`Group is not active (status: ${group.status})`);
  }
  if (!checkAllContributed(groupId)) {
    throw new Error("Not all members have contributed for the current cycle.");
  }
  if (!Array.isArray(group.recipientQueue) || group.recipientQueue.length === 0) {
    throw new Error("No recipients remaining in queue.");
  }
}

/**
 * Prepares an unsigned Soroban transaction XDR for `trigger_payout`.
 */
async function preparePayout(groupId, callerPublicKey) {
  const group = store.getGroup(groupId);
  validatePayoutPreconditions(group, groupId);

  if (!group.contractGroupId || !soroban.isContractConfigured()) {
    throw new Error("Soroban contract is not configured for this group.");
  }

  const tx = await soroban.buildTriggerPayoutTx({
    contractGroupId: group.contractGroupId,
    callerPublicKey,
  });

  return {
    ...tx,
    recipient: group.recipientQueue[0],
    amount: group.contributionAmount * group.members.length,
  };
}

/**
 * Triggers the payout for the current cycle, advances the cycle, and rotates the queue.
 */
async function triggerPayout(groupId, options = {}) {
  const group = store.getGroup(groupId);
  validatePayoutPreconditions(group, groupId);

  const recipient = group.recipientQueue[0];
  const pot = group.contributionAmount * group.members.length;
  const completedCycle = group.currentCycle;

  // Non-custodial contract flow without signedXdr yet: return unsigned XDR
  if (
    !options.signedXdr &&
    group.contractGroupId &&
    soroban.isContractConfigured() &&
    options.callerPublicKey
  ) {
    const prepared = await soroban.buildTriggerPayoutTx({
      contractGroupId: group.contractGroupId,
      callerPublicKey: options.callerPublicKey,
    });
    return {
      requiresSignature: true,
      ...prepared,
      recipient,
      amount: pot,
    };
  }

  let txHash;
  if (options.signedXdr) {
    if (group.contractGroupId && soroban.isContractConfigured()) {
      const res = await soroban.submitSignedTx(options.signedXdr);
      txHash = res.txHash;
    } else {
      const res = await submitHorizonSignedXdr(options.signedXdr);
      txHash = res.txHash;
    }
  } else {
    // Recorded off-chain / multisig settlement reference
    txHash = `payout-${crypto.randomUUID()}`;
  }

  if (!Array.isArray(group.receivedMembers)) {
    group.receivedMembers = [];
  }
  if (!group.receivedMembers.includes(recipient)) {
    group.receivedMembers.push(recipient);
  }

  group.recipientQueue = group.recipientQueue.slice(1);
  group.currentCycle += 1;
  group.cycleStartedAt = Date.now();

  const totalCycles = group.totalCycles || group.members.length;
  if (group.currentCycle > totalCycles || group.recipientQueue.length === 0) {
    group.status = "completed";
  }

  store.saveGroup(group);
  store.recordTransaction(group.id, {
    type: "payout",
    cycle: completedCycle,
    recipient,
    amount: pot,
    txHash,
  });

  return {
    success: true,
    txHash,
    recipient,
    amount: pot,
    cycle: completedCycle,
    groupStatus: {
      id: group.id,
      currentCycle: group.currentCycle,
      totalCycles,
      status: group.status,
      nextRecipient: group.recipientQueue[0] || null,
      receivedMembers: [...group.receivedMembers],
    },
  };
}

module.exports = {
  triggerPayout,
  preparePayout,
};
