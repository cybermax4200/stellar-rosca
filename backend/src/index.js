require("dotenv").config();
const express = require("express");
const cors = require("cors");
const groupRoutes = require("./routes/groups");

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(
  cors({
    origin: process.env.CORS_ORIGIN || "*",
  }),
);
app.use(express.json());

// Handle malformed JSON request bodies cleanly
app.use((err, req, res, next) => {
  if (err instanceof SyntaxError && err.status === 400 && "body" in err) {
    return res.status(400).json({ error: "Invalid JSON payload" });
  }
  return next(err);
});

// Routes
app.use("/api/groups", groupRoutes);

/**
 * Health check endpoint
 * Returns basic status and configured Stellar network
 */
app.get("/health", (req, res) => {
  res.json({
    status: "ok",
    network: process.env.STELLAR_NETWORK || "testnet",
  });
});

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`Server is running on port ${PORT}`);
    console.log(
      `Stellar Network: ${process.env.STELLAR_NETWORK || "testnet"}`,
    );
  });
}

module.exports = app;
