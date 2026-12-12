const {
  Keypair,
  TransactionBuilder,
  Asset,
  Operation,
  Memo,
  StrKey,
} = require("@stellar/stellar-sdk");
const {
  initStellarServer,
  getNetworkPassphrase,
  buildPaymentXdr,
  submitHorizonSignedXdr,
} = require("./stellar");
const soroban = require("./soroban");
const store = require("./store");

function validateContributionPreconditions(group, memberPublicKey, amountInStroops) {
  if (!group) {
    throw new Error("Group not found");
  }
  if (group.status !== "active") {
    throw new Error(`Group is not active (status: ${group.status})`);
  }
  if (!group.members.includes(memberPublicKey)) {
    throw new Error(`Member ${memberPublicKey} is not part of group ${group.id}`);
  }
  if (amountInStroops !== group.contributionAmount) {
    throw new Error(
      `Contribution amount must equal group contributionAmount (${group.contributionAmount} stroops)`,
    );
  }

  const cycleContributions = Array.isArray(group.contributions?.[group.currentCycle])
    ? group.contributions[group.currentCycle]
    : [];

  if (cycleContributions.includes(memberPublicKey)) {
    throw new Error(
      `Member ${memberPublicKey} has already contributed this cycle`,
    );
  }
}

function finalizeContributionState(group, memberPublicKey, amountInStroops, txHash) {
  if (!group.contributions) {
    group.contributions = {};
  }
  if (!Array.isArray(group.contributions[group.currentCycle])) {
    group.contributions[group.currentCycle] = [];
  }

  const cycleContributions = group.contributions[group.currentCycle];
  if (!cycleContributions.includes(memberPublicKey)) {
    cycleContributions.push(memberPublicKey);
  }

  store.saveGroup(group);
  store.recordTransaction(group.id, {
    type: "contribution",
    cycle: group.currentCycle,
    member: memberPublicKey,
    amount: amountInStroops,
    txHash,
  });

  const groupStatus = {
    id: group.id,
    currentCycle: group.currentCycle,
    status: group.status,
    allContributed: checkAllContributed(group.id),
    contributedThisCycle: [...cycleContributions],
    totalMembers: group.members.length,
  };

  return { txHash, groupStatus };
}

/**
 * Records a contribution from a member using their secret key (direct signing mode).
 */
async function recordContribution(groupId, memberSecret, amountInStroops) {
  const group = store.getGroup(groupId);
  if (!group) {
    throw new Error(`Group not found: ${groupId}`);
  }

  const memberKeypair = Keypair.fromSecret(memberSecret);
  const memberPublicKey = memberKeypair.publicKey();

  validateContributionPreconditions(group, memberPublicKey, amountInStroops);

  const xlmAmount = (amountInStroops / 10_000_000).toFixed(7);
  const server = initStellarServer();
  const networkPassphrase = getNetworkPassphrase();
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
  return finalizeContributionState(
    group,
    memberPublicKey,
    amountInStroops,
    result.hash,
  );
}

/**
 * Prepares an unsigned XDR transaction for a member contribution (Freighter flow).
 */
async function prepareContribution(groupId, memberPublicKey, amountInStroops) {
  if (!memberPublicKey || !StrKey.isValidEd25519PublicKey(memberPublicKey)) {
    throw new Error("Invalid memberPublicKey.");
  }

  const group = store.getGroup(groupId);
  if (!group) {
    throw new Error(`Group not found: ${groupId}`);
  }

  validateContributionPreconditions(group, memberPublicKey, amountInStroops);

  if (group.contractGroupId && soroban.isContractConfigured()) {
    return soroban.buildContributeTx({
      contractGroupId: group.contractGroupId,
      memberPublicKey,
      amount: amountInStroops,
    });
  }

  if (!group.groupAccountPublicKey) {
    throw new Error("Group has no treasury account or contract ID configured.");
  }

  return buildPaymentXdr({
    sourcePublicKey: memberPublicKey,
    destinationPublicKey: group.groupAccountPublicKey,
    amountInStroops,
    memo: `r:${groupId.slice(0, 8)}:c${group.currentCycle}`,
  });
}

/**
 * Submits a wallet-signed contribution XDR and updates group state.
 */
async function confirmContribution(
  groupId,
  memberPublicKey,
  amountInStroops,
  signedXdr,
) {
  if (!memberPublicKey || !StrKey.isValidEd25519PublicKey(memberPublicKey)) {
    throw new Error("Invalid memberPublicKey.");
  }
  if (!signedXdr) {
    throw new Error("signedXdr is required.");
  }

  const group = store.getGroup(groupId);
  if (!group) {
    throw new Error(`Group not found: ${groupId}`);
  }

  validateContributionPreconditions(group, memberPublicKey, amountInStroops);

  let txHash;
  if (group.contractGroupId && soroban.isContractConfigured()) {
    const res = await soroban.submitSignedTx(signedXdr);
    txHash = res.txHash;
  } else {
    const res = await submitHorizonSignedXdr(signedXdr);
    txHash = res.txHash;
  }

  return finalizeContributionState(
    group,
    memberPublicKey,
    amountInStroops,
    txHash,
  );
}

/**
 * Checks whether all members of a group have contributed in the current cycle.
 */
function checkAllContributed(groupId) {
  const group = store.getGroup(groupId);
  if (!group) {
    throw new Error(`Group not found: ${groupId}`);
  }

  const cycleContributions = group.contributions?.[group.currentCycle];
  if (!Array.isArray(cycleContributions)) {
    return false;
  }

  return group.members.every((member) => cycleContributions.includes(member));
}

module.exports = {
  recordContribution,
  prepareContribution,
  confirmContribution,
  checkAllContributed,
};
