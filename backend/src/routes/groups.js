const express = require("express");
const router = express.Router();
const {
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
} = require("../group");
const {
  recordContribution,
  prepareContribution,
  confirmContribution,
} = require("../contribution");
const { triggerPayout, preparePayout } = require("../payout");
const soroban = require("../soroban");
const { syncContractEvents } = require("../indexer");
const { getInteractiveUrl } = require("../anchor");

function mapErrorStatus(err) {
  const msg = (err && err.message) || "";
  const lower = msg.toLowerCase();
  if (lower.includes("not found")) return 404;
  if (
    lower.includes("not part of") ||
    lower.includes("only the group admin") ||
    lower.includes("only group members") ||
    lower.includes("not authorized")
  )
    return 403;
  if (lower.includes("already contributed") || lower.includes("already paused")) return 409;
  if (
    lower.includes("must equal") ||
    lower.includes("must be") ||
    lower.includes("at least 2") ||
    lower.includes("invalid") ||
    lower.includes("duplicate") ||
    lower.includes("not active") ||
    lower.includes("not paused") ||
    lower.includes("already completed") ||
    lower.includes("deadline") ||
    lower.includes("not all members") ||
    lower.includes("cannot add") ||
    lower.includes("already in the group") ||
    lower.includes("required")
  ) {
    return 400;
  }
  return 500;
}

/**
 * GET /
 * Lists all groups, optionally filtered by ?member=G...
 */
router.get("/", (req, res) => {
  try {
    const groups = listGroups(req.query.member);
    res.json({ groups });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * POST /create
 * Creates a new ROSCA group (supports either adminSecret or non-custodial adminPublicKey).
 */
router.post("/create", async (req, res) => {
  const {
    adminSecret,
    adminPublicKey,
    members,
    contributionAmount,
    cycleDurationDays,
    contractGroupId,
    groupAccountPublicKey,
    name,
  } = req.body;

  if (
    (!adminSecret && !adminPublicKey) ||
    !members ||
    contributionAmount === undefined ||
    cycleDurationDays === undefined
  ) {
    return res.status(400).json({
      error:
        "Missing required fields: (adminSecret or adminPublicKey), members, contributionAmount, and cycleDurationDays are required.",
    });
  }

  if (!Array.isArray(members) || members.length < 2) {
    return res.status(400).json({
      error: "Members must be an array with at least 2 public keys.",
    });
  }

  try {
    let group;
    if (adminSecret) {
      group = await createGroup(
        adminSecret,
        members,
        contributionAmount,
        cycleDurationDays,
        { contractGroupId, name },
      );
    } else {
      group = await createGroupRecord({
        adminPublicKey,
        members,
        contributionAmount,
        cycleDurationDays,
        contractGroupId,
        groupAccountPublicKey,
        name,
      });
    }
    res.status(201).json(group);
  } catch (error) {
    const status = mapErrorStatus(error);
    res.status(status).json({
      error: "Failed to create group",
      details: error.message,
    });
  }
});

/**
 * POST /prepare
 * Builds an unsigned XDR transaction for client-side wallet signing (Freighter).
 */
router.post("/prepare", async (req, res) => {
  const { action, groupId, ...params } = req.body;

  if (!action) {
    return res.status(400).json({
      error: "action is required (create | contribute | payout | pause | unpause | refund).",
    });
  }

  try {
    if (action === "create") {
      const prepared = await prepareCreateGroup(params);
      return res.json(prepared);
    }
    if (action === "contribute") {
      if (!groupId) return res.status(400).json({ error: "groupId is required." });
      const prepared = await prepareContribution(
        groupId,
        params.memberPublicKey,
        params.amount,
      );
      return res.json(prepared);
    }
    if (action === "payout") {
      if (!groupId) return res.status(400).json({ error: "groupId is required." });
      const prepared = await preparePayout(groupId, params.callerPublicKey);
      return res.json(prepared);
    }
    if (action === "pause") {
      if (!groupId) return res.status(400).json({ error: "groupId is required." });
      const prepared = await preparePauseGroup(groupId, params.adminPublicKey);
      return res.json(prepared);
    }
    if (action === "unpause") {
      if (!groupId) return res.status(400).json({ error: "groupId is required." });
      const prepared = await prepareUnpauseGroup(groupId, params.adminPublicKey);
      return res.json(prepared);
    }
    if (action === "refund") {
      if (!groupId) return res.status(400).json({ error: "groupId is required." });
      const prepared = await prepareRefundCycle(groupId, params.callerPublicKey || params.adminPublicKey);
      return res.json(prepared);
    }
    if (action === "deposit_collateral") {
      if (!groupId) return res.status(400).json({ error: "groupId is required." });
      const group = store.getGroup(groupId);
      if (!group || !group.contractGroupId) {
        return res.status(400).json({ error: "On-chain contractGroupId is required." });
      }
      const prepared = await soroban.buildDepositCollateralTx({
        contractGroupId: group.contractGroupId,
        memberPublicKey: params.memberPublicKey,
      });
      return res.json(prepared);
    }
    if (action === "slash_defaulter") {
      if (!groupId) return res.status(400).json({ error: "groupId is required." });
      const group = store.getGroup(groupId);
      if (!group || !group.contractGroupId) {
        return res.status(400).json({ error: "On-chain contractGroupId is required." });
      }
      const prepared = await soroban.buildSlashDefaulterTx({
        contractGroupId: group.contractGroupId,
        callerPublicKey: params.callerPublicKey,
        defaulterPublicKey: params.defaulterPublicKey,
      });
      return res.json(prepared);
    }
    if (action === "evict_defaulter") {
      if (!groupId) return res.status(400).json({ error: "groupId is required." });
      const group = store.getGroup(groupId);
      if (!group || !group.contractGroupId) {
        return res.status(400).json({ error: "On-chain contractGroupId is required." });
      }
      const prepared = await soroban.buildEvictDefaulterTx({
        contractGroupId: group.contractGroupId,
        callerPublicKey: params.callerPublicKey,
        defaulterPublicKey: params.defaulterPublicKey,
      });
      return res.json(prepared);
    }
    if (action === "replace_defaulter") {
      if (!groupId) return res.status(400).json({ error: "groupId is required." });
      const group = store.getGroup(groupId);
      if (!group || !group.contractGroupId) {
        return res.status(400).json({ error: "On-chain contractGroupId is required." });
      }
      const prepared = await soroban.buildReplaceDefaulterTx({
        contractGroupId: group.contractGroupId,
        adminPublicKey: params.adminPublicKey || group.admin,
        defaulterPublicKey: params.defaulterPublicKey,
        replacementPublicKey: params.replacementPublicKey,
      });
      return res.json(prepared);
    }
    if (action === "withdraw_collateral") {
      if (!groupId) return res.status(400).json({ error: "groupId is required." });
      const group = store.getGroup(groupId);
      if (!group || !group.contractGroupId) {
        return res.status(400).json({ error: "On-chain contractGroupId is required." });
      }
      const prepared = await soroban.buildWithdrawCollateralTx({
        contractGroupId: group.contractGroupId,
        memberPublicKey: params.memberPublicKey,
      });
      return res.json(prepared);
    }
    return res.status(400).json({ error: `Unsupported action: ${action}` });
  } catch (err) {
    res.status(mapErrorStatus(err)).json({ error: err.message });
  }
});

/**
 * POST /submit
 * Submits a client-signed XDR transaction and updates backend state.
 */
router.post("/submit", async (req, res) => {
  const { action, signedXdr, groupId, memberPublicKey, amount } = req.body;

  if (!action || !signedXdr) {
    return res.status(400).json({ error: "action and signedXdr are required." });
  }

  try {
    if (action === "create") {
      const result = await soroban.submitSignedTx(signedXdr);
      const contractGroupId =
        typeof result.returnValue === "number" || typeof result.returnValue === "bigint"
          ? Number(result.returnValue)
          : null;
      const group = await createGroupRecord({
        adminPublicKey: req.body.adminPublicKey,
        members: req.body.members,
        contributionAmount: req.body.contributionAmount,
        cycleDurationDays: req.body.cycleDurationDays,
        collateralAmount: req.body.collateralAmount,
        keeperFeeBps: req.body.keeperFeeBps,
        assetCode: req.body.assetCode,
        tokenAddress: req.body.tokenAddress,
        yieldVault: req.body.yieldVault,
        oracle: req.body.oracle,
        contractGroupId,
        name: req.body.name,
      });
      return res.status(201).json({ txHash: result.txHash, group });
    }
    if (action === "deposit_collateral") {
      if (!groupId) return res.status(400).json({ error: "groupId is required." });
      const group = store.getGroup(groupId);
      if (!group) return res.status(404).json({ error: `Group not found: ${groupId}` });
      const result = await soroban.submitSignedTx(signedXdr);
      store.recordTransaction(group.id, {
        type: "deposit_collateral",
        cycle: group.currentCycle,
        member: memberPublicKey || null,
        amount: group.collateralAmount || 0,
        txHash: result.txHash,
      });
      return res.json({ success: true, txHash: result.txHash, returnValue: result.returnValue });
    }
    if (action === "slash_defaulter") {
      if (!groupId) return res.status(400).json({ error: "groupId is required." });
      const group = store.getGroup(groupId);
      if (!group) return res.status(404).json({ error: `Group not found: ${groupId}` });
      const result = await soroban.submitSignedTx(signedXdr);
      const defaulter = req.body.defaulterPublicKey;
      if (defaulter) {
        if (!group.contributions) group.contributions = {};
        if (!Array.isArray(group.contributions[group.currentCycle])) {
          group.contributions[group.currentCycle] = [];
        }
        if (!group.contributions[group.currentCycle].includes(defaulter)) {
          group.contributions[group.currentCycle].push(defaulter);
        }
        store.saveGroup(group);
      }
      store.recordTransaction(group.id, {
        type: "slash_defaulter",
        cycle: group.currentCycle,
        caller: req.body.callerPublicKey || null,
        defaulter: defaulter || null,
        amount: group.contributionAmount || 0,
        txHash: result.txHash,
      });
      return res.json({ success: true, txHash: result.txHash, returnValue: result.returnValue });
    }
    if (action === "evict_defaulter") {
      if (!groupId) return res.status(400).json({ error: "groupId is required." });
      const group = store.getGroup(groupId);
      if (!group) return res.status(404).json({ error: `Group not found: ${groupId}` });
      const result = await soroban.submitSignedTx(signedXdr);
      const defaulter = req.body.defaulterPublicKey;
      if (defaulter) {
        group.members = (group.members || []).filter((m) => m !== defaulter);
        group.recipientQueue = (group.recipientQueue || []).filter((m) => m !== defaulter);
        group.totalCycles = group.members.length;
        if (group.members.length < 2 || group.currentCycle > group.totalCycles) {
          group.status = "completed";
        }
        store.saveGroup(group);
      }
      store.recordTransaction(group.id, {
        type: "evict_defaulter",
        cycle: group.currentCycle,
        caller: req.body.callerPublicKey || null,
        defaulter: defaulter || null,
        amount: 0,
        txHash: result.txHash,
      });
      return res.json({ success: true, txHash: result.txHash, returnValue: result.returnValue });
    }
    if (action === "replace_defaulter") {
      if (!groupId) return res.status(400).json({ error: "groupId is required." });
      const group = store.getGroup(groupId);
      if (!group) return res.status(404).json({ error: `Group not found: ${groupId}` });
      const result = await soroban.submitSignedTx(signedXdr);
      const defaulter = req.body.defaulterPublicKey;
      const replacement = req.body.replacementPublicKey;
      if (defaulter && replacement) {
        group.members = (group.members || []).map((m) => (m === defaulter ? replacement : m));
        group.recipientQueue = (group.recipientQueue || []).map((m) =>
          m === defaulter ? replacement : m,
        );
        store.saveGroup(group);
      }
      store.recordTransaction(group.id, {
        type: "replace_defaulter",
        cycle: group.currentCycle,
        defaulter: defaulter || null,
        replacement: replacement || null,
        amount: group.collateralAmount || 0,
        txHash: result.txHash,
      });
      return res.json({ success: true, txHash: result.txHash, returnValue: result.returnValue });
    }
    if (action === "withdraw_collateral") {
      if (!groupId) return res.status(400).json({ error: "groupId is required." });
      const group = store.getGroup(groupId);
      if (!group) return res.status(404).json({ error: `Group not found: ${groupId}` });
      const result = await soroban.submitSignedTx(signedXdr);
      store.recordTransaction(group.id, {
        type: "withdraw_collateral",
        cycle: group.currentCycle,
        member: memberPublicKey || null,
        amount:
          typeof result.returnValue === "number" || typeof result.returnValue === "bigint"
            ? Number(result.returnValue)
            : group.collateralAmount || 0,
        txHash: result.txHash,
      });
      return res.json({ success: true, txHash: result.txHash, returnValue: result.returnValue });
    }
    if (action === "contribute") {
      if (!groupId) return res.status(400).json({ error: "groupId is required." });
      const result = await confirmContribution(
        groupId,
        memberPublicKey,
        amount,
        signedXdr,
      );
      return res.json({ success: true, ...result });
    }
    if (action === "payout") {
      if (!groupId) return res.status(400).json({ error: "groupId is required." });
      const result = await triggerPayout(groupId, { signedXdr });
      return res.json(result);
    }
    if (action === "pause") {
      if (!groupId) return res.status(400).json({ error: "groupId is required." });
      const result = await pauseGroup(groupId, {
        adminPublicKey: req.body.adminPublicKey,
        signedXdr,
      });
      return res.json(result);
    }
    if (action === "unpause") {
      if (!groupId) return res.status(400).json({ error: "groupId is required." });
      const result = await unpauseGroup(groupId, {
        adminPublicKey: req.body.adminPublicKey,
        signedXdr,
      });
      return res.json(result);
    }
    if (action === "refund") {
      if (!groupId) return res.status(400).json({ error: "groupId is required." });
      const result = await refundCycle(groupId, {
        callerPublicKey: req.body.callerPublicKey || req.body.adminPublicKey,
        adminPublicKey: req.body.adminPublicKey,
        signedXdr,
      });
      return res.json(result);
    }
    return res.status(400).json({ error: `Unsupported action: ${action}` });
  } catch (err) {
    res.status(mapErrorStatus(err)).json({ error: err.message });
  }
});

/**
 * POST /:id/contribute
 * Records a member contribution (direct memberSecret OR signedXdr + memberPublicKey).
 */
router.post("/:id/contribute", async (req, res) => {
  const { memberSecret, memberPublicKey, signedXdr, amount } = req.body;

  if ((!memberSecret && !memberPublicKey) || amount === undefined) {
    return res.status(400).json({
      error: "Missing required fields: (memberSecret or memberPublicKey) and amount are required.",
    });
  }

  if (typeof amount !== "number" || amount <= 0) {
    return res
      .status(400)
      .json({ error: "amount must be a positive number (in stroops)." });
  }

  try {
    let result;
    if (memberSecret) {
      result = await recordContribution(req.params.id, memberSecret, amount);
    } else {
      result = await confirmContribution(
        req.params.id,
        memberPublicKey,
        amount,
        signedXdr,
      );
    }
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(mapErrorStatus(err)).json({ error: err.message });
  }
});

/**
 * GET /:id/status
 * Returns the full state of a group.
 */
router.get("/:id/status", async (req, res) => {
  try {
    const status = await getGroupStatus(req.params.id);
    res.json(status);
  } catch (err) {
    res.status(mapErrorStatus(err)).json({ error: err.message });
  }
});

/**
 * POST /:id/payout
 * Triggers payout for the current cycle when all members have contributed.
 */
router.post("/:id/payout", async (req, res) => {
  try {
    const result = await triggerPayout(req.params.id, req.body || {});
    res.json(result);
  } catch (err) {
    res.status(mapErrorStatus(err)).json({ error: err.message });
  }
});

/**
 * GET /:id/members
 * Lists all members of a group and their contribution/payout status.
 */
router.get("/:id/members", async (req, res) => {
  try {
    const members = await getGroupMembers(req.params.id);
    res.json(members);
  } catch (err) {
    res.status(mapErrorStatus(err)).json({ error: err.message });
  }
});

/**
 * POST /:id/members
 * Adds a member to an active group before cycle 1 contributions start.
 */
router.post("/:id/members", async (req, res) => {
  try {
    const group = await addMember(req.params.id, req.body?.memberAddress);
    res.status(201).json(group);
  } catch (err) {
    res.status(mapErrorStatus(err)).json({ error: err.message });
  }
});

/**
 * POST /:id/pause
 * Pauses an active group (admin only).
 */
router.post("/:id/pause", async (req, res) => {
  try {
    const result = await pauseGroup(req.params.id, req.body || {});
    res.json(result);
  } catch (err) {
    res.status(mapErrorStatus(err)).json({ error: err.message });
  }
});

/**
 * POST /:id/unpause
 * Resumes a paused group and resets the cycle timer (admin only).
 */
router.post("/:id/unpause", async (req, res) => {
  try {
    const result = await unpauseGroup(req.params.id, req.body || {});
    res.json(result);
  } catch (err) {
    res.status(mapErrorStatus(err)).json({ error: err.message });
  }
});

/**
 * POST /:id/refund
 * Refunds current-cycle contributions after the cycle deadline has passed (admin only).
 */
router.post("/:id/refund", async (req, res) => {
  try {
    const result = await refundCycle(req.params.id, req.body || {});
    res.json(result);
  } catch (err) {
    res.status(mapErrorStatus(err)).json({ error: err.message });
  }
});

/**
 * GET /:id/keeper-tasks
 * Returns machine-readable keeper tasks (payouts & overdue defaulter slashes) for AI agents.
 */
router.get("/:id/keeper-tasks", (req, res) => {
  try {
    const tasks = getKeeperTasks(req.params.id);
    res.json(tasks);
  } catch (err) {
    res.status(mapErrorStatus(err)).json({ error: err.message });
  }
});

/**
 * POST /sync-events
 * Reconciles Soroban contract events into local state.
 */
router.post("/sync-events", async (req, res) => {
  try {
    const result = await syncContractEvents(req.body || {});
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * POST /:id/anchor-url
 * Requests a SEP-24 interactive deposit/withdraw URL for fiat on/off-ramp.
 */
router.post("/:id/anchor-url", async (req, res) => {
  try {
    const group = store.getGroup(req.params.id);
    if (!group) {
      return res.status(404).json({ error: `Group not found: ${req.params.id}` });
    }
    const result = await getInteractiveUrl({
      type: req.body?.type || "deposit",
      assetCode: req.body?.assetCode || group.assetCode || "USDC",
      account: req.body?.account,
      amount: req.body?.amount,
      domain: req.body?.domain,
      sep10Token: req.body?.sep10Token,
    });
    res.json(result);
  } catch (err) {
    res.status(mapErrorStatus(err)).json({ error: err.message });
  }
});

module.exports = router;
