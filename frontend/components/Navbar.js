import Link from 'next/link';
import { useState } from 'react';
import { useWallet } from '../context/WalletContext';
import { shortenAddress } from '../lib/api';

export default function Navbar() {
  const {
    publicKey,
    walletMode,
    freighterAvailable,
    connecting,
    connectFreighter,
    connectManual,
    disconnect,
  } = useWallet();

  const [showModal, setShowModal] = useState(false);
  const [manualInput, setManualInput] = useState('');
  const [error, setError] = useState('');

  async function handleConnectClick() {
    setError('');
    if (freighterAvailable) {
      try {
        await connectFreighter();
        return;
      } catch (err) {
        setError(err.message);
      }
    }
    setShowModal(true);
  }

  function handleManualSubmit(e) {
    e.preventDefault();
    setError('');
    try {
      connectManual(manualInput);
      setManualInput('');
      setShowModal(false);
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <>
      <nav className="flex items-center justify-between px-6 md:px-8 py-4 border-b border-gray-100 bg-white">
        <div className="flex items-center gap-6">
          <Link
            href="/"
            className="text-xl font-bold tracking-tight text-indigo-600"
          >
            stellar-rosca
          </Link>
          <div className="hidden sm:flex items-center gap-4 text-sm font-medium text-gray-600">
            <Link href="/dashboard" className="hover:text-indigo-600 transition">
              Dashboard
            </Link>
            <Link
              href="/create-group"
              className="hover:text-indigo-600 transition"
            >
              Create Circle
            </Link>
          </div>
        </div>

        <div className="flex items-center gap-3">
          {publicKey ? (
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1.5 bg-indigo-50 text-indigo-700 px-3 py-1.5 rounded-lg text-xs font-mono">
                <span className="w-2 h-2 rounded-full bg-green-500" />
                {shortenAddress(publicKey)}
                {walletMode === 'manual' && (
                  <span className="text-indigo-400 font-sans">(view)</span>
                )}
              </span>
              <button
                onClick={disconnect}
                className="text-xs text-gray-500 hover:text-gray-800 px-2 py-1.5 rounded border border-gray-200 transition"
              >
                Disconnect
              </button>
            </div>
          ) : (
            <button
              onClick={handleConnectClick}
              disabled={connecting}
              className="bg-indigo-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-indigo-700 transition disabled:opacity-50"
            >
              {connecting ? 'Connecting...' : 'Connect Wallet'}
            </button>
          )}
        </div>
      </nav>

      {showModal && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 px-4">
          <div className="bg-white rounded-xl shadow-xl max-w-md w-full p-6">
            <h2 className="text-lg font-bold text-gray-900 mb-2">
              Connect Stellar Wallet
            </h2>
            <p className="text-sm text-gray-500 mb-4">
              {freighterAvailable
                ? 'Freighter was detected, or enter a Testnet public key manually.'
                : 'Freighter extension was not detected. Enter a Stellar public key (G...) to browse circles in read/dev mode.'}
            </p>
            {error && (
              <div className="mb-3 p-2.5 rounded bg-red-50 text-red-700 text-xs">
                {error}
              </div>
            )}
            <form onSubmit={handleManualSubmit} className="space-y-3">
              <input
                type="text"
                value={manualInput}
                onChange={(e) => setManualInput(e.target.value)}
                placeholder="GABC... (56-character Stellar public key)"
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="px-4 py-2 text-sm text-gray-600 hover:text-gray-900"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="bg-indigo-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-indigo-700"
                >
                  Connect Address
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
