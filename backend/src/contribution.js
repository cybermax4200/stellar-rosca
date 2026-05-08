const {
  Horizon,
  Keypair,
  TransactionBuilder,
  Networks,
  Asset,
  Operation,
  Memo,
} = require("@stellar/stellar-sdk");
const { initStellarServer } = require("./stellar");

// Re-use the in-memory store from group.js
// We import the map indirectly via the module so tests can mock it cleanly.
const groupModule = require("./group");

/**
 * Returns the in-memory groups Map from the group module.
 * Extracted as a helper so tests can inject their own store via jest.mock.
 *
 * @returns {Map} The groups store.
 */
function getGroupsStore() {
  return groupModule._groups;
}

/**
 * Records a contribution from a member to a ROSCA group.
 *
 * Builds and submits a native XLM payment from the member's account to the
 * group treasury account on the Stellar network, then updates the in-memory
 * group state to reflect the contribution.
 *
 * @param {string} groupId        - The UUID of the group.
 * @param {string} memberSecret   - The secret key of the contributing member.
 * @param {number} amountInStroops - The contribution amount in stroops (1 XLM = 10_000_000 stroops).
 * @returns {Promise<{ txHash: string, groupStatus: Object }>}
 *   An object containing the Stellar transaction hash and the updated group state.
 * @throws {Error} If the group is not found, the member does not belong to the group,
 *   or the Stellar transaction fails.
 */
async function recordContribution(groupId, memberSecret, amountInStroops) {
  const groups = getGroupsStore();
  const group = groups.get(groupId);

  if (!group) {
    throw new Error(`Group not found: ${groupId}`);
  }

  const memberKeypair = Keypair.fromSecret(memberSecret);
  const memberPublicKey = memberKeypair.publicKey();

  // Verify the member belongs to this group
  if (!group.members.includes(memberPublicKey)) {
    throw new Error(
      `Member ${memberPublicKey} is not part of group ${groupId}`,
    );
  }

  // Initialise contribution tracking map if it doesn't exist yet
  if (!group.contributions) {
    group.contributions = {};
  }
  if (!group.contributions[group.currentCycle]) {
    group.contributions[group.currentCycle] = new Set();
  }

  const cycleContributions = group.contributions[group.currentCycle];

  if (cycleContributions.has(memberPublicKey)) {
    throw new Error(
      `Member ${memberPublicKey} has already contributed this cycle`,
    );
  }

  // Convert stroops to XLM string for the Stellar SDK (e.g. 10_000_000 → "1.0000000")
  const xlmAmount = (amountInStroops / 10_000_000).toFixed(7);

  // Build and submit the payment transaction
  const server = initStellarServer();
  const networkPassphrase =
    process.env.STELLAR_NETWORK === "mainnet"
      ? Networks.PUBLIC
      : Networks.TESTNET;

  const sourceAccount = await server.loadAccount(memberPublicKey);

  const tx = new TransactionBuilder(sourceAccount, {
    fee: await server.fetchBaseFee(),
    networkPassphrase,
  })
    .addOperation(
      Operation.payment({
        destination: group.groupAccountPublicKey,
        asset: Asset.native(),
        amount: xlmAmount,
      }),
    )
    .addMemo(Memo.text(`r:${groupId.slice(0, 8)}:c${group.currentCycle}`))
    .setTimeout(30)
    .build();

  tx.sign(memberKeypair);

  const result = await server.submitTransaction(tx);
  const txHash = result.hash;

  // Update in-memory state
  cycleContributions.add(memberPublicKey);

  const groupStatus = {
    id: group.id,
    currentCycle: group.currentCycle,
    status: group.status,
    allContributed: checkAllContributed(groupId),
    contributedThisCycle: [...cycleContributions],
    totalMembers: group.members.length,
  };

  return { txHash, groupStatus };
}

/**
 * Checks whether all members of a group have contributed in the current cycle.
 *
 * @param {string} groupId - The UUID of the group.
 * @returns {boolean} `true` if every member has contributed this cycle, `false` otherwise.
 * @throws {Error} If the group is not found.
 */
function checkAllContributed(groupId) {
  const groups = getGroupsStore();
  const group = groups.get(groupId);

  if (!group) {
    throw new Error(`Group not found: ${groupId}`);
  }

  if (!group.contributions || !group.contributions[group.currentCycle]) {
    return false;
  }

  const cycleContributions = group.contributions[group.currentCycle];
  return group.members.every((member) => cycleContributions.has(member));
}

module.exports = { recordContribution, checkAllContributed };
