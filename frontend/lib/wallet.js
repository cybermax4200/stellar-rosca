import { StrKey } from '@stellar/stellar-sdk';

export function getFreighterApi() {
  if (typeof window === 'undefined') return null;
  // Support Varial (formerly Freighter) as well as legacy Freighter globals
  return window.varial || window.freighterApi || window.freighter || null;
}

export function getMetaMaskStellarProvider() {
  if (typeof window === 'undefined') return null;
  if (window.ethereum && window.ethereum.isMetaMask) {
    return window.ethereum;
  }
  return null;
}

export function isFreighterInstalled() {
  return Boolean(getFreighterApi() || getMetaMaskStellarProvider());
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
  if (api) {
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
  }

  const metamask = getMetaMaskStellarProvider();
  if (metamask) {
    const accounts = await metamask.request({
      method: 'stellar_requestAccounts',
    });
    if (Array.isArray(accounts) && accounts[0]) {
      return accounts[0];
    }
  }

  throw new Error('Varial, Freighter, or MetaMask Stellar wallet is not installed.');
}

export async function signWithFreighter(xdr, networkPassphrase) {
  const api = getFreighterApi();
  if (api && typeof api.signTransaction === 'function') {
    const res = await api.signTransaction(xdr, {
      networkPassphrase:
        networkPassphrase || 'Test SDF Network ; September 2015',
    });

    if (typeof res === 'string') return res;
    if (res?.signedTxXdr) return res.signedTxXdr;
    if (res?.xdr) return res.xdr;
    throw new Error('Wallet returned an unexpected signing response.');
  }

  const metamask = getMetaMaskStellarProvider();
  if (metamask) {
    const res = await metamask.request({
      method: 'stellar_signTransaction',
      params: { xdr, networkPassphrase },
    });
    if (typeof res === 'string') return res;
    if (res?.signedTxXdr) return res.signedTxXdr;
    if (res?.xdr) return res.xdr;
  }

  throw new Error('Varial, Freighter, or MetaMask Stellar wallet is required to sign transactions.');
}
