import { createContext, useContext, useEffect, useState } from 'react';
import {
  connectFreighterWallet,
  isFreighterInstalled,
  isValidStellarAddress,
  signWithFreighter,
} from '../lib/wallet';

const STORAGE_KEY = 'stellar_rosca_wallet_pubkey';
const MODE_KEY = 'stellar_rosca_wallet_mode';

const WalletContext = createContext({
  publicKey: null,
  walletMode: null,
  freighterAvailable: false,
  connecting: false,
  connectFreighter: async () => {},
  connectManual: () => {},
  disconnect: () => {},
  signXdr: async () => {},
});

export function WalletProvider({ children }) {
  const [publicKey, setPublicKey] = useState(null);
  const [walletMode, setWalletMode] = useState(null);
  const [freighterAvailable, setFreighterAvailable] = useState(false);
  const [connecting, setConnecting] = useState(false);

  useEffect(() => {
    setFreighterAvailable(isFreighterInstalled());
    try {
      const savedKey = localStorage.getItem(STORAGE_KEY);
      const savedMode = localStorage.getItem(MODE_KEY);
      if (savedKey && isValidStellarAddress(savedKey)) {
        setPublicKey(savedKey);
        setWalletMode(savedMode || 'manual');
      }
    } catch {
      // Ignore storage access errors
    }
  }, []);

  async function connectFreighter() {
    setConnecting(true);
    try {
      const key = await connectFreighterWallet();
      setPublicKey(key);
      setWalletMode('freighter');
      localStorage.setItem(STORAGE_KEY, key);
      localStorage.setItem(MODE_KEY, 'freighter');
      return key;
    } finally {
      setConnecting(false);
    }
  }

  function connectManual(address) {
    const trimmed = (address || '').trim();
    if (!isValidStellarAddress(trimmed)) {
      throw new Error('Please enter a valid Stellar public key (G...).');
    }
    setPublicKey(trimmed);
    setWalletMode('manual');
    localStorage.setItem(STORAGE_KEY, trimmed);
    localStorage.setItem(MODE_KEY, 'manual');
    return trimmed;
  }

  function disconnect() {
    setPublicKey(null);
    setWalletMode(null);
    localStorage.removeItem(STORAGE_KEY);
    localStorage.removeItem(MODE_KEY);
  }

  async function signXdr(xdr, networkPassphrase) {
    if (walletMode !== 'freighter' || !isFreighterInstalled()) {
      throw new Error(
        'Varial, Freighter, or MetaMask Stellar wallet is required to sign XDR transactions in wallet mode.',
      );
    }
    return signWithFreighter(xdr, networkPassphrase);
  }

  return (
    <WalletContext.Provider
      value={{
        publicKey,
        walletMode,
        freighterAvailable,
        connecting,
        connectFreighter,
        connectManual,
        disconnect,
        signXdr,
      }}
    >
      {children}
    </WalletContext.Provider>
  );
}

export function useWallet() {
  return useContext(WalletContext);
}
