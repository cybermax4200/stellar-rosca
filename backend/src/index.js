require('dotenv').config();
const express = require('express');
const cors = require('cors');
const groupRoutes = require('./routes/groups');

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(cors());
app.use(express.json());

// Routes
app.use('/api/groups', groupRoutes);

/**
 * Health check endpoint
 * Returns basic status and configured Stellar network
 */
app.get('/health', (req, res) => {
  res.json({
    status: "ok",
    network: process.env.STELLAR_NETWORK || 'not configured'
  });
});

// Start the server
app.listen(PORT, () => {
  console.log(`Server is running on port ${PORT}`);
  console.log(`Stellar Network: ${process.env.STELLAR_NETWORK || 'not configured'}`);
});
