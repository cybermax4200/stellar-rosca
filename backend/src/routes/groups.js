const express = require('express');
const router = express.Router();

/**
 * POST /create
 * Stub for creating a group.
 */
router.post('/create', (req, res) => {
  res.json({ message: "not implemented yet", endpoint: "POST /create" });
});

/**
 * POST /:id/contribute
 * Stub for contributing to a group.
 */
router.post('/:id/contribute', (req, res) => {
  res.json({ message: "not implemented yet", endpoint: "POST /:id/contribute" });
});

/**
 * GET /:id/status
 * Stub for getting group status.
 */
router.get('/:id/status', (req, res) => {
  res.json({ message: "not implemented yet", endpoint: "GET /:id/status" });
});

/**
 * POST /:id/payout
 * Stub for triggering payout.
 */
router.post('/:id/payout', (req, res) => {
  res.json({ message: "not implemented yet", endpoint: "POST /:id/payout" });
});

/**
 * GET /:id/members
 * Stub for listing members.
 */
router.get('/:id/members', (req, res) => {
  res.json({ message: "not implemented yet", endpoint: "GET /:id/members" });
});

module.exports = router;
