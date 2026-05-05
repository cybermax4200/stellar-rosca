const { Horizon, Keypair, TransactionBuilder, Networks, Asset, Operation } = require('@stellar/stellar-sdk');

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

/**
 * Creates a new multisig account on Stellar for the group treasury.
 * 
 * @param {Keypair} adminKeypair - The keypair of the admin funding/starting the multisig.
 * @param {string[]} memberPublicKeys - Array of member public keys to add as signers.
 * @param {number} threshold - The med/high threshold for the account.
 * @returns {Promise<{groupAccountPublicKey: string, groupAccountSecretKey: string}>}
 */
async function createMultisigAccount(adminKeypair, memberPublicKeys, threshold) {
  if (process.env.STELLAR_NETWORK !== 'testnet') {
    throw new Error("Multisig creation is currently configured for testnet only.");
  }

  // Generate new keypair for the group treasury
  const groupKeypair = Keypair.random();
  const publicKey = groupKeypair.publicKey();
  const secretKey = groupKeypair.secret();

  // 1. Fund the new account via Friendbot
  await fundTestnetAccount(publicKey);

  // 2. Load the account to get the current sequence number
  const server = initStellarServer();
  const account = await server.loadAccount(publicKey);

  // 3. Build transaction to add signers and set thresholds
  let transaction = new TransactionBuilder(account, {
    fee: await server.fetchBaseFee(),
    networkPassphrase: Networks.TESTNET,
  });

  // Add each member as a signer with weight 1
  for (const memberKey of memberPublicKeys) {
    transaction.addOperation(Operation.setOptions({
      signer: {
        ed25519PublicKey: memberKey,
        weight: 1,
      }
    }));
  }

  // Set thresholds
  transaction.addOperation(Operation.setOptions({
    lowThreshold: 1,
    medThreshold: threshold,
    highThreshold: threshold,
    masterWeight: 1, // Admin (if they keep the key) or the account itself has weight 1
  }));

  transaction.setTimeout(30);
  const tx = transaction.build();
  tx.sign(groupKeypair);

  const result = await server.submitTransaction(tx);
  console.log(`Multisig account created: ${publicKey}`);

  return {
    groupAccountPublicKey: publicKey,
    groupAccountSecretKey: secretKey,
  };
}

/**
 * Fetches the balances for a given Stellar account.
 * 
 * @param {string} publicKey - The public key to query.
 * @returns {Promise<Array<{asset: string, balance: string}>>}
 */
async function getAccountBalance(publicKey) {
  const server = initStellarServer();
  const account = await server.loadAccount(publicKey);
  
  return account.balances.map(b => ({
    asset: b.asset_type === 'native' ? 'XLM' : `${b.asset_code}:${b.asset_issuer}`,
    balance: b.balance
  }));
}

module.exports = {
  initStellarServer,
  fundTestnetAccount,
  createMultisigAccount,
  getAccountBalance
};
