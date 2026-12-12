import Link from 'next/link';
import { useRouter } from 'next/router';
import { useCallback, useEffect, useState } from 'react';
import CycleProgress from '../../components/CycleProgress';
import { useWallet } from '../../context/WalletContext';
import {
  contribute,
  formatStroopsToXlm,
  getGroupMembers,
  getGroupStatus,
  prepareTx,
  shortenAddress,
  submitSignedTx,
  triggerPayout,
} from '../../lib/api';

export default function GroupDetail() {
  const router = useRouter();
  const { id } = router.query;
  const { publicKey, walletMode, signXdr } = useWallet();

  const [group, setGroup] = useState(null);
  const [membersData, setMembersData] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionMsg, setActionMsg] = useState('');
  const [memberSecret, setMemberSecret] = useState('');
  const [busy, setBusy] = useState(false);

  const loadGroup = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError('');
    try {
      const [statusRes, membersRes] = await Promise.all([
        getGroupStatus(id),
        getGroupMembers(id),
      ]);
      setGroup(statusRes);
      setMembersData(membersRes.members || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    loadGroup();
  }, [loadGroup]);

  async function handleContributeWithWallet() {
    if (!publicKey || !group) return;
    setBusy(true);
    setError('');
    setActionMsg('');
    try {
      const prepared = await prepareTx({
        action: 'contribute',
        groupId: group.id,
        memberPublicKey: publicKey,
        amount: group.contributionAmount,
      });
      const signedXdr = await signXdr(prepared.xdr, prepared.networkPassphrase);
      const res = await submitSignedTx({
        action: 'contribute',
        groupId: group.id,
        memberPublicKey: publicKey,
        amount: group.contributionAmount,
        signedXdr,
      });
      setActionMsg(`Contribution submitted! Tx: ${res.txHash}`);
      await loadGroup();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleContributeWithSecret(e) {
    e.preventDefault();
    if (!memberSecret.trim() || !group) return;
    setBusy(true);
    setError('');
    setActionMsg('');
    try {
      const res = await contribute(group.id, {
        memberSecret: memberSecret.trim(),
        amount: group.contributionAmount,
      });
      setMemberSecret('');
      setActionMsg(`Contribution recorded! Tx: ${res.txHash}`);
      await loadGroup();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleTriggerPayout() {
    if (!group) return;
    setBusy(true);
    setError('');
    setActionMsg('');
    try {
      const res = await triggerPayout(group.id, {
        callerPublicKey: publicKey || undefined,
      });
      if (res.requiresSignature && res.xdr) {
        const signedXdr = await signXdr(res.xdr, res.networkPassphrase);
        const submitted = await submitSignedTx({
          action: 'payout',
          groupId: group.id,
          signedXdr,
        });
        setActionMsg(
          `Payout of ${formatStroopsToXlm(submitted.amount)} XLM sent to ${shortenAddress(submitted.recipient)}!`,
        );
      } else {
        setActionMsg(
          `Payout of ${formatStroopsToXlm(res.amount)} XLM sent to ${shortenAddress(res.recipient)}!`,
        );
      }
      await loadGroup();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <div className="max-w-4xl mx-auto px-6 py-12 text-center text-gray-500">
        Loading circle details...
      </div>
    );
  }

  if (!group) {
    return (
      <div className="max-w-4xl mx-auto px-6 py-12 text-center">
        <p className="text-red-600 mb-4">{error || 'Circle not found'}</p>
        <Link href="/dashboard" className="text-indigo-600 underline text-sm">
          Back to Dashboard
        </Link>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto px-6 py-10 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <Link
            href="/dashboard"
            className="text-xs text-indigo-600 hover:underline"
          >
            ← Back to Dashboard
          </Link>
          <h1 className="text-3xl font-bold text-gray-900 mt-1">
            {group.name || `Circle ${group.id.slice(0, 8)}`}
          </h1>
          <p className="text-xs font-mono text-gray-400 mt-1">{group.id}</p>
        </div>

        <span
          className={`self-start sm:self-center text-xs font-semibold px-3 py-1.5 rounded-full capitalize ${
            group.status === 'active'
              ? 'bg-green-100 text-green-700'
              : 'bg-indigo-100 text-indigo-700'
          }`}
        >
          {group.status}
        </span>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm">
          {error}
        </div>
      )}

      {actionMsg && (
        <div className="p-4 rounded-xl bg-green-50 border border-green-200 text-green-800 text-sm">
          {actionMsg}
        </div>
      )}

      <CycleProgress
        currentCycle={group.currentCycle}
        totalCycles={group.totalCycles}
        nextPayoutDate={group.nextPayoutDate}
        status={group.status}
      />

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-white p-5 rounded-xl border border-gray-100 shadow-sm">
          <p className="text-xs text-gray-400 uppercase">Contribution</p>
          <p className="text-2xl font-bold text-gray-900 mt-1">
            {formatStroopsToXlm(group.contributionAmount)} XLM
          </p>
        </div>
        <div className="bg-white p-5 rounded-xl border border-gray-100 shadow-sm">
          <p className="text-xs text-gray-400 uppercase">Cycle Pot</p>
          <p className="text-2xl font-bold text-gray-900 mt-1">
            {formatStroopsToXlm(
              group.contributionAmount * group.members.length,
            )}{' '}
            XLM
          </p>
        </div>
        <div className="bg-white p-5 rounded-xl border border-gray-100 shadow-sm">
          <p className="text-xs text-gray-400 uppercase">Current Recipient</p>
          <p className="text-sm font-mono font-semibold text-indigo-600 mt-2 truncate">
            {group.currentRecipient || 'Completed'}
          </p>
        </div>
      </div>

      {/* Actions */}
      {group.status === 'active' && (
        <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div>
              <h2 className="text-lg font-semibold text-gray-900">
                Cycle {group.currentCycle} Actions
              </h2>
              <p className="text-xs text-gray-500">
                {group.contributedThisCycle.length} of {group.members.length}{' '}
                members have contributed this cycle.
              </p>
            </div>

            <button
              onClick={handleTriggerPayout}
              disabled={!group.allContributed || busy}
              className="bg-emerald-600 text-white px-5 py-2.5 rounded-lg text-sm font-semibold hover:bg-emerald-700 transition disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {busy ? 'Processing...' : 'Trigger Payout'}
            </button>
          </div>

          <div className="pt-4 border-t border-gray-100 grid grid-cols-1 md:grid-cols-2 gap-4">
            {walletMode === 'freighter' && publicKey && (
              <div className="p-4 rounded-lg bg-indigo-50 border border-indigo-100">
                <p className="text-xs font-medium text-indigo-900 mb-2">
                  Sign with Connected Freighter Wallet
                </p>
                <button
                  onClick={handleContributeWithWallet}
                  disabled={busy}
                  className="w-full bg-indigo-600 text-white py-2 rounded-lg text-sm font-medium hover:bg-indigo-700 transition disabled:opacity-50"
                >
                  Contribute {formatStroopsToXlm(group.contributionAmount)} XLM
                </button>
              </div>
            )}

            <form
              onSubmit={handleContributeWithSecret}
              className="p-4 rounded-lg bg-gray-50 border border-gray-200 space-y-2"
            >
              <label className="block text-xs font-medium text-gray-700">
                Testnet Direct Contribution (Member Secret Key)
              </label>
              <div className="flex gap-2">
                <input
                  type="password"
                  value={memberSecret}
                  onChange={(e) => setMemberSecret(e.target.value)}
                  placeholder="SMEMBER..."
                  className="flex-1 border border-gray-300 rounded-lg px-3 py-1.5 text-xs font-mono bg-white"
                />
                <button
                  type="submit"
                  disabled={busy || !memberSecret.trim()}
                  className="bg-gray-900 text-white px-3.5 py-1.5 rounded-lg text-xs font-medium hover:bg-gray-800 disabled:opacity-40"
                >
                  Pay
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Members */}
      <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-6">
        <h2 className="text-lg font-semibold text-gray-900 mb-4">
          Members ({membersData.length})
        </h2>
        <div className="divide-y divide-gray-100">
          {membersData.map((m) => (
            <div
              key={m.address}
              className="py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2"
            >
              <span className="font-mono text-xs text-gray-700 break-all">
                {m.address}
              </span>
              <div className="flex items-center gap-2">
                {m.isCurrentRecipient && (
                  <span className="text-xs px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-700 font-medium">
                    Next Payout
                  </span>
                )}
                {m.hasContributed ? (
                  <span className="text-xs px-2 py-0.5 rounded-full bg-green-100 text-green-700 font-medium">
                    Contributed
                  </span>
                ) : (
                  <span className="text-xs px-2 py-0.5 rounded-full bg-gray-100 text-gray-500">
                    Pending
                  </span>
                )}
                {m.hasReceived && (
                  <span className="text-xs px-2 py-0.5 rounded-full bg-purple-100 text-purple-700 font-medium">
                    Paid Out
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Transaction History */}
      {Array.isArray(group.transactions) && group.transactions.length > 0 && (
        <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-6">
          <h2 className="text-lg font-semibold text-gray-900 mb-4">
            Transaction History
          </h2>
          <div className="space-y-2 text-xs">
            {group.transactions.map((tx, idx) => (
              <div
                key={idx}
                className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-lg bg-gray-50"
              >
                <span className="font-semibold capitalize text-gray-800">
                  {tx.type} (Cycle {tx.cycle})
                </span>
                <span className="font-mono text-gray-600">
                  {shortenAddress(tx.member || tx.recipient)} •{' '}
                  {formatStroopsToXlm(tx.amount)} XLM
                </span>
                <span className="font-mono text-gray-400 truncate max-w-[200px]">
                  {tx.txHash}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
