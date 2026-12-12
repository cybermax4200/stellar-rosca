const {
  Horizon,
  Keypair,
  TransactionBuilder,
  Networks,
  Asset,
  Operation,
  Memo,
} = require("@stellar/stellar-sdk");

/**
 * Returns the Stellar network passphrase based on STELLAR_NETWORK.
 */
function getNetworkPassphrase() {
  return process.env.STELLAR_NETWORK === "mainnet"
    ? Networks.PUBLIC
    : Networks.TESTNET;
}

/**
 * Initializes and returns a Stellar Horizon Server instance.
 * Uses HORIZON_URL from environment variables.
 *
 * @returns {Horizon.Server} A Horizon Server instance.
 */
function initStellarServer() {
  const isMainnet = process.env.STELLAR_NETWORK === "mainnet";
  const defaultUrl = isMainnet
    ? "https://horizon.stellar.org"
    : "https://horizon-testnet.stellar.org";
  const horizonUrl = process.env.HORIZON_URL || defaultUrl;
  const server = new Horizon.Server(horizonUrl);

  console.log(`Connected to Stellar network via: ${horizonUrl}`);
  return server;
}

/**
 * Calls Stellar Friendbot to fund a testnet account.
 *
 * @param {string} publicKey - The public key of the account to fund.
 * @throws {Error} If the network is set to 'mainnet'.
 * @returns {Promise<Object>} The response from Friendbot.
 */
async function fundTestnetAccount(publicKey) {
  if (process.env.STELLAR_NETWORK === "mainnet") {
    throw new Error("Friendbot funding is only available on testnet.");
  }

  const response = await fetch(
    `https://friendbot.stellar.org?addr=${encodeURIComponent(publicKey)}`,
  );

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
  const isMainnet = process.env.STELLAR_NETWORK === "mainnet";
  const networkPassphrase = getNetworkPassphrase();
  const server = initStellarServer();

  // Generate new keypair for the group treasury
  const groupKeypair = Keypair.random();
  const publicKey = groupKeypair.publicKey();
  const secretKey = groupKeypair.secret();

  // 1. Fund the new account (Friendbot on testnet, createAccount on mainnet)
  if (!isMainnet) {
    await fundTestnetAccount(publicKey);
  } else {
    const adminAccount = await server.loadAccount(adminKeypair.publicKey());
    const createTx = new TransactionBuilder(adminAccount, {
      fee: await server.fetchBaseFee(),
      networkPassphrase,
    })
      .addOperation(
        Operation.createAccount({
          destination: publicKey,
          startingBalance: "2.5",
        }),
      )
      .setTimeout(30)
      .build();

    createTx.sign(adminKeypair);
    await server.submitTransaction(createTx);
  }

  // 2. Load the newly funded account to get the current sequence number
  const account = await server.loadAccount(publicKey);

  // 3. Build transaction to add signers and set thresholds
  let transaction = new TransactionBuilder(account, {
    fee: await server.fetchBaseFee(),
    networkPassphrase,
  });

  for (const memberKey of memberPublicKeys) {
    transaction.addOperation(
      Operation.setOptions({
        signer: {
          ed25519PublicKey: memberKey,
          weight: 1,
        },
      }),
    );
  }

  transaction.addOperation(
    Operation.setOptions({
      lowThreshold: 1,
      medThreshold: threshold,
      highThreshold: threshold,
      masterWeight: 1,
    }),
  );

  transaction.setTimeout(30);
  const tx = transaction.build();
  tx.sign(groupKeypair);

  await server.submitTransaction(tx);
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

  return account.balances.map((b) => ({
    asset: b.asset_type === "native" ? "XLM" : `${b.asset_code}:${b.asset_issuer}`,
    balance: b.balance,
  }));
}

/**
 * Builds an unsigned native XLM payment transaction XDR for client-side wallet signing.
 */
async function buildPaymentXdr({
  sourcePublicKey,
  destinationPublicKey,
  amountInStroops,
  memo,
}) {
  const server = initStellarServer();
  const networkPassphrase = getNetworkPassphrase();
  const sourceAccount = await server.loadAccount(sourcePublicKey);
  const xlmAmount = (amountInStroops / 10_000_000).toFixed(7);

  let builder = new TransactionBuilder(sourceAccount, {
    fee: await server.fetchBaseFee(),
    networkPassphrase,
  }).addOperation(
    Operation.payment({
      destination: destinationPublicKey,
      asset: Asset.native(),
      amount: xlmAmount,
    }),
  );

  if (memo) {
    builder = builder.addMemo(Memo.text(memo));
  }

  const tx = builder.setTimeout(300).build();
  return {
    xdr: tx.toXDR(),
    networkPassphrase,
  };
}

/**
 * Submits a client-signed Horizon transaction XDR.
 */
async function submitHorizonSignedXdr(signedXdr) {
  const server = initStellarServer();
  const networkPassphrase = getNetworkPassphrase();
  const tx = TransactionBuilder.fromXDR(signedXdr, networkPassphrase);
  const result = await server.submitTransaction(tx);
  return { txHash: result.hash };
}

module.exports = {
  getNetworkPassphrase,
  initStellarServer,
  fundTestnetAccount,
  createMultisigAccount,
  getAccountBalance,
  buildPaymentXdr,
  submitHorizonSignedXdr,
};
