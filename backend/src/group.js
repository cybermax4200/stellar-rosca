const crypto = require("crypto");
const { Keypair } = require("@stellar/stellar-sdk");
const { createMultisigAccount } = require("./stellar");

// In-memory store for groups
// TODO: Replace with a persistent database (PostgreSQL/MongoDB) in a later phase.
const groups = new Map();

/**
 * Creates a new ROSCA group on the Stellar network.
 *
 * @param {string} adminSecret - Secret key of the administrator.
 * @param {string[]} memberPublicKeys - Array of member public keys.
 * @param {number} contributionAmount - Amount each member contributes (in stroops/XLM).
 * @param {number} cycleDays - Duration of each cycle in days.
 * @returns {Promise<Object>} The created group object.
 */
async function createGroup(
  adminSecret,
  memberPublicKeys,
  contributionAmount,
  cycleDays,
) {
  // Validation
  if (!memberPublicKeys || memberPublicKeys.length < 2) {
    throw new Error("A group must have at least 2 members.");
  }
  if (contributionAmount <= 0) {
    throw new Error("Contribution amount must be greater than zero.");
  }

  const adminKeypair = Keypair.fromSecret(adminSecret);
  const adminPublicKey = adminKeypair.publicKey();

  // Create the multisig treasury account on Stellar
  // Threshold is set to the number of members (or a majority, here we use majority + 1 if needed,
  // but for simplicity in this stage, we can set it to a fixed value or based on members.
  // Let's use 1 for low (contributions) and a threshold for payouts.
  const threshold = Math.ceil(memberPublicKeys.length / 2) + 1;
  const { groupAccountPublicKey, groupAccountSecretKey } =
    await createMultisigAccount(adminKeypair, memberPublicKeys, threshold);

  // Shuffle member list for recipient queue
  const recipientQueue = [...memberPublicKeys].sort(() => Math.random() - 0.5);

  const group = {
    id: crypto.randomUUID(),
    admin: adminPublicKey,
    members: memberPublicKeys,
    contributionAmount,
    cycleDurationDays: cycleDays,
    currentCycle: 1,
    recipientQueue,
    groupAccountPublicKey,
    createdAt: Date.now(),
    status: "active",
  };

  groups.set(group.id, group);

  return group;
}

/**
 * Retrieves the status of a specific ROSCA group.
 *
 * @param {string} groupId - The ID of the group.
 * @throws {Error} Not implemented yet.
 */
async function getGroupStatus(groupId) {
  throw new Error("not implemented yet");
}

/**
 * Adds a member to an existing ROSCA group.
 *
 * @param {string} groupId - The ID of the group.
 * @param {string} memberAddress - Public key of the member to add.
 * @throws {Error} Not implemented yet.
 */
async function addMember(groupId, memberAddress) {
  throw new Error("not implemented yet");
}

module.exports = {
  createGroup,
  getGroupStatus,
  addMember,
  // Exported for use by contribution.js and tests; not part of the public HTTP API.
  _groups: groups,
};
