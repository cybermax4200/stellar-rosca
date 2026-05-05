const { Horizon } = require('@stellar/stellar-sdk');

/**
 * Initializes and returns a Stellar Horizon Server instance.
 * Uses HORIZON_URL from environment variables.
 * 
 * @returns {Horizon.Server} A Horizon Server instance.
 */
function initStellarServer() {
  const horizonUrl = process.env.HORIZON_URL || 'https://horizon-testnet.stellar.org';
  const server = new Horizon.Server(horizonUrl);
  
  console.log(`Connected to Stellar network via: ${horizonUrl}`);
  return server;
}

/**
 * Calls Stellar Friendbot to fund a testnet account.
 * 
 * @param {string} publicKey - The public key of the account to fund.
 * @throws {Error} If the network is not set to 'testnet'.
 * @returns {Promise<Object>} The response from Friendbot.
 */
async function fundTestnetAccount(publicKey) {
  if (process.env.STELLAR_NETWORK !== 'testnet') {
    throw new Error("Friendbot funding is only available on testnet.");
  }

  const response = await fetch(`https://friendbot.stellar.org?addr=${encodeURIComponent(publicKey)}`);
  
  if (!response.ok) {
    throw new Error(`Friendbot failed: ${response.statusText}`);
  }

  return await response.json();
}

module.exports = {
  initStellarServer,
  fundTestnetAccount
};
