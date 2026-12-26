import { useRouter } from 'next/router';
import { useEffect, useState } from 'react';
import { useWallet } from '../context/WalletContext';
import { createGroup } from '../lib/api';
import { isValidStellarAddress } from '../lib/wallet';

const STELLAR_ASSETS = [
  { code: 'USDC', label: 'USDC (Circle USD)' },
  { code: 'USDT0', label: 'USDT0 (Omnichain Tether)' },
  { code: 'USDe', label: 'USDe (Ethena Synthetic USD)' },
  { code: 'PYUSD', label: 'PYUSD (PayPal USD)' },
  { code: 'EURC', label: 'EURC (Circle Euro)' },
  { code: 'YLDS', label: 'YLDS (Yield-Bearing USD)' },
  { code: 'XLM', label: 'XLM (Stellar Lumens)' },
];

export default function CreateGroup() {
  const router = useRouter();
  const { publicKey } = useWallet();

  const [name, setName] = useState('');
  const [assetCode, setAssetCode] = useState('USDC');
  const [members, setMembers] = useState(['', '']);
  const [contributionXlm, setContributionXlm] = useState('10');
  const [collateralUnits, setCollateralUnits] = useState('10');
  const [keeperFeeBps, setKeeperFeeBps] = useState('50');
  const [cycleDurationDays, setCycleDurationDays] = useState('7');
  const [signingMode, setSigningMode] = useState('wallet'); // 'wallet' | 'secret'
  const [adminSecret, setAdminSecret] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (publicKey) {
      setMembers((prev) => {
        if (!prev[0]) {
          const next = [...prev];
          next[0] = publicKey;
          return next;
        }
        return prev;
      });
    }
  }, [publicKey]);

  function handleMemberChange(idx, val) {
    setMembers((prev) => prev.map((m, i) => (i === idx ? val : m)));
  }

  function addMemberField() {
    setMembers((prev) => [...prev, '']);
  }

  function removeMemberField(idx) {
    if (members.length <= 2) return;
    setMembers((prev) => prev.filter((_, i) => i !== idx));
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');

    const cleanedMembers = members.map((m) => m.trim()).filter(Boolean);
    if (cleanedMembers.length < 2) {
      setError('At least 2 valid Stellar member public keys are required.');
      return;
    }

    for (const m of cleanedMembers) {
      if (!isValidStellarAddress(m)) {
        setError(`Invalid Stellar public key: ${m}`);
        return;
      }
    }

    if (new Set(cleanedMembers).size !== cleanedMembers.length) {
      setError('Duplicate member addresses are not allowed.');
      return;
    }

    const xlm = Number(contributionXlm);
    const days = Number(cycleDurationDays);
    if (!xlm || xlm <= 0) {
      setError('Contribution amount must be greater than 0 XLM.');
      return;
    }
    if (!days || days <= 0) {
      setError('Cycle duration must be at least 1 day.');
      return;
    }

    const contributionAmount = Math.round(xlm * 10_000_000);
    const collateralAmount = Math.round((Number(collateralUnits) || 0) * 10_000_000);
    const feeBps = Math.min(500, Math.max(0, Number(keeperFeeBps) || 0));

    const payload = {
      name: name.trim() || undefined,
      assetCode,
      members: cleanedMembers,
      contributionAmount,
      collateralAmount,
      keeperFeeBps: feeBps,
      cycleDurationDays: days,
    };

    if (signingMode === 'secret') {
      if (!adminSecret.trim()) {
        setError('Admin secret key is required in Testnet Dev Secret mode.');
        return;
      }
      payload.adminSecret = adminSecret.trim();
    } else {
      const adminPub = publicKey || cleanedMembers[0];
      if (!isValidStellarAddress(adminPub)) {
        setError('Connect a wallet or enter a valid first member public key.');
        return;
      }
      payload.adminPublicKey = adminPub;
    }

    setSubmitting(true);
    try {
      const created = await createGroup(payload);
      router.push(`/groups/${created.id}`);
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="max-w-2xl mx-auto px-6 py-10">
      <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-8">
        <h1 className="text-2xl font-bold text-gray-900 mb-2">
          Create a Savings Circle
        </h1>
        <p className="text-sm text-gray-500 mb-6">
          Configure members, Stellar dollar/asset, collateral protection, and keeper incentives.
        </p>

        {error && (
          <div className="mb-5 p-3.5 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-5">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Circle Name (optional)
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Monthly Builders Chama"
              className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Settlement Asset
              </label>
              <select
                value={assetCode}
                onChange={(e) => setAssetCode(e.target.value)}
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                {STELLAR_ASSETS.map((a) => (
                  <option key={a.code} value={a.code}>
                    {a.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Contribution per Cycle ({assetCode})
              </label>
              <input
                type="number"
                step="0.0000001"
                min="0.0000001"
                value={contributionXlm}
                onChange={(e) => setContributionXlm(e.target.value)}
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                required
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Cycle Duration (Days)
              </label>
              <input
                type="number"
                min="1"
                value={cycleDurationDays}
                onChange={(e) => setCycleDurationDays(e.target.value)}
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                required
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Collateral Deposit ({assetCode})
              </label>
              <input
                type="number"
                step="0.0000001"
                min="0"
                value={collateralUnits}
                onChange={(e) => setCollateralUnits(e.target.value)}
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Keeper Fee (bps, max 500)
              </label>
              <input
                type="number"
                min="0"
                max="500"
                value={keeperFeeBps}
                onChange={(e) => setKeeperFeeBps(e.target.value)}
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="block text-sm font-medium text-gray-700">
                Members (Stellar Public Keys)
              </label>
              <button
                type="button"
                onClick={addMemberField}
                className="text-xs font-medium text-indigo-600 hover:text-indigo-800"
              >
                + Add Member
              </button>
            </div>
            <div className="space-y-2">
              {members.map((addr, idx) => (
                <div key={idx} className="flex gap-2">
                  <input
                    type="text"
                    value={addr}
                    onChange={(e) => handleMemberChange(idx, e.target.value)}
                    placeholder={`Member ${idx + 1} (G...)`}
                    className="flex-1 border border-gray-300 rounded-lg px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    required
                  />
                  {members.length > 2 && (
                    <button
                      type="button"
                      onClick={() => removeMemberField(idx)}
                      className="px-3 py-2 text-xs text-red-600 border border-red-200 rounded-lg hover:bg-red-50"
                    >
                      Remove
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="pt-2 border-t border-gray-100">
            <label className="block text-sm font-medium text-gray-700 mb-2">
              Provisioning Mode
            </label>
            <div className="flex gap-3 mb-3">
              <button
                type="button"
                onClick={() => setSigningMode('wallet')}
                className={`flex-1 py-2 px-3 rounded-lg text-xs font-medium border transition ${
                  signingMode === 'wallet'
                    ? 'bg-indigo-50 border-indigo-300 text-indigo-700'
                    : 'bg-white border-gray-200 text-gray-600'
                }`}
              >
                Non-custodial (Public Key)
              </button>
              <button
                type="button"
                onClick={() => setSigningMode('secret')}
                className={`flex-1 py-2 px-3 rounded-lg text-xs font-medium border transition ${
                  signingMode === 'secret'
                    ? 'bg-indigo-50 border-indigo-300 text-indigo-700'
                    : 'bg-white border-gray-200 text-gray-600'
                }`}
              >
                Testnet Multisig (Admin Secret)
              </button>
            </div>

            {signingMode === 'secret' && (
              <input
                type="password"
                value={adminSecret}
                onChange={(e) => setAdminSecret(e.target.value)}
                placeholder="SADMIN... (Testnet secret to fund & configure multisig)"
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            )}
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full bg-indigo-600 text-white py-2.5 rounded-lg font-semibold hover:bg-indigo-700 transition disabled:opacity-50"
          >
            {submitting ? 'Creating Circle...' : 'Create Savings Circle'}
          </button>
        </form>
      </div>
    </div>
  );
}
