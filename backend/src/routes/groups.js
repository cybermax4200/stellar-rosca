const express = require("express");
const router = express.Router();
const { createGroup } = require("../group");
const { recordContribution } = require("../contribution");

/**
 * POST /create
 * Creates a new ROSCA group and its Stellar treasury account.
 *
 * Body: { adminSecret, members, contributionAmount, cycleDurationDays }
 */
router.post("/create", async (req, res) => {
  const { adminSecret, members, contributionAmount, cycleDurationDays } =
    req.body;

  // Basic validation
  if (!adminSecret || !members || !contributionAmount || !cycleDurationDays) {
    return res.status(400).json({
      error:
        "Missing required fields: adminSecret, members, contributionAmount, and cycleDurationDays are all required.",
    });
  }

  if (!Array.isArray(members) || members.length < 2) {
    return res.status(400).json({
      error: "Members must be an array with at least 2 public keys.",
    });
  }

  try {
    const group = await createGroup(
      adminSecret,
      members,
      contributionAmount,
      cycleDurationDays,
    );
    res.status(201).json(group);
  } catch (error) {
    console.error("Group creation failed:", error);
    res.status(500).json({
      error: "Failed to create group",
      details: error.message,
    });
  }
});

/**
 * POST /:id/contribute
 * Records a member contribution for the current cycle.
 *
 * Body: { memberSecret, amount }
 *   memberSecret {string} - Secret key of the contributing member.
 *   amount       {number} - Contribution amount in stroops.
 */
router.post("/:id/contribute", async (req, res) => {
  const { memberSecret, amount } = req.body;

  if (!memberSecret || !amount) {
    return res.status(400).json({
      error: "Missing required fields: memberSecret and amount are required.",
    });
  }

  if (typeof amount !== "number" || amount <= 0) {
    return res
      .status(400)
      .json({ error: "amount must be a positive number (in stroops)." });
  }

  try {
    const { txHash, groupStatus } = await recordContribution(
      req.params.id,
      memberSecret,
      amount,
    );
    res.json({ success: true, txHash, groupStatus });
  } catch (err) {
    console.error("Contribution failed:", err);
    const status = err.message.includes("not found")
      ? 404
      : err.message.includes("not part of")
        ? 403
        : 500;
    res.status(status).json({ error: err.message });
  }
});

/**
 * GET /:id/status
 * Stub for getting group status.
 */
router.get("/:id/status", (req, res) => {
  res.json({ message: "not implemented yet", endpoint: "GET /:id/status" });
});

/**
 * POST /:id/payout
 * Stub for triggering payout.
 */
router.post("/:id/payout", (req, res) => {
  res.json({ message: "not implemented yet", endpoint: "POST /:id/payout" });
});

/**
 * GET /:id/members
 * Stub for listing members.
 */
router.get("/:id/members", (req, res) => {
  res.json({ message: "not implemented yet", endpoint: "GET /:id/members" });
});

module.exports = router;
