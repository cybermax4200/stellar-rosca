import { StrKey } from '@stellar/stellar-sdk';

export function getFreighterApi() {
  if (typeof window === 'undefined') return null;
  return window.freighterApi || window.freighter || null;
}

export function isFreighterInstalled() {
  return Boolean(getFreighterApi());
}

export function isValidStellarAddress(address) {
  try {
    return typeof address === 'string' && StrKey.isValidEd25519PublicKey(address.trim());
  } catch {
    return false;
  }
}

export async function connectFreighterWallet() {
  const api = getFreighterApi();
  if (!api) {
    throw new Error('Freighter wallet extension is not installed.');
  }

  if (typeof api.requestAccess === 'function') {
    const res = await api.requestAccess();
    if (res?.address) return res.address;
    if (typeof res === 'string') return res;
  }

  if (typeof api.getAddress === 'function') {
    const res = await api.getAddress();
    if (res?.address) return res.address;
    if (typeof res === 'string') return res;
  }

  if (typeof api.getPublicKey === 'function') {
    return await api.getPublicKey();
  }

  throw new Error('Unable to retrieve public key from Freighter.');
}

export async function signWithFreighter(xdr, networkPassphrase) {
  const api = getFreighterApi();
  if (!api || typeof api.signTransaction !== 'function') {
    throw new Error('Freighter wallet is required to sign transactions.');
  }

  const res = await api.signTransaction(xdr, {
    networkPassphrase:
      networkPassphrase || 'Test SDF Network ; September 2015',
  });

  if (typeof res === 'string') return res;
  if (res?.signedTxXdr) return res.signedTxXdr;
  if (res?.xdr) return res.xdr;
  throw new Error('Freighter returned an unexpected signing response.');
}
