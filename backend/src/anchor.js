/**
 * SEP-24 Stellar Anchor integration helper for fiat on/off-ramps
 * (USDC, EURC, USDT0, etc.).
 */

const DEFAULT_ANCHOR_DOMAIN =
  process.env.STELLAR_ANCHOR_DOMAIN || "testanchor.stellar.org";

const HOSTNAME_RE =
  /^(?=.{1,253}$)(?!-)(?:[a-zA-Z0-9-]{1,63}(?<!-)\.)+[a-zA-Z]{2,63}$/;

function assertValidDomain(domain) {
  if (typeof domain !== "string" || !HOSTNAME_RE.test(domain.trim())) {
    throw new Error(`Invalid anchor domain: ${domain}`);
  }
  return domain.trim().toLowerCase();
}

/**
 * Discovers the TRANSFER_SERVER_SEP0024 endpoint from an anchor's stellar.toml.
 */
async function discoverSep24Server(domain = DEFAULT_ANCHOR_DOMAIN) {
  const safeDomain = assertValidDomain(domain);
  const url = `https://${safeDomain}/.well-known/stellar.toml`;
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Failed to fetch stellar.toml from ${safeDomain}: ${res.status}`);
  }
  const toml = await res.text();
  const match = toml.match(/TRANSFER_SERVER_SEP0024\s*=\s*"([^"]+)"/);
  if (!match) {
    throw new Error(`TRANSFER_SERVER_SEP0024 not found in ${safeDomain} stellar.toml`);
  }
  return match[1].replace(/\/$/, "");
}

/**
 * Requests a SEP-24 interactive deposit or withdraw URL for a Stellar account.
 */
async function getInteractiveUrl({
  type = "deposit",
  assetCode = "USDC",
  account,
  amount,
  domain = DEFAULT_ANCHOR_DOMAIN,
  sep10Token = null,
}) {
  if (type !== "deposit" && type !== "withdraw") {
    throw new Error("type must be 'deposit' or 'withdraw'.");
  }
  if (!account) {
    throw new Error("account public key is required.");
  }

  const transferServer = await discoverSep24Server(domain);
  const endpoint = `${transferServer}/transactions/${type}/interactive`;
  const headers = { "Content-Type": "application/json" };
  if (sep10Token) {
    headers.Authorization = `Bearer ${sep10Token}`;
  }

  const body = {
    asset_code: assetCode,
    account,
    ...(amount ? { amount: String(amount) } : {}),
  };

  const res = await fetch(endpoint, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Anchor SEP-24 request failed (${res.status}): ${text}`);
  }

  return res.json();
}

module.exports = {
  discoverSep24Server,
  getInteractiveUrl,
};
