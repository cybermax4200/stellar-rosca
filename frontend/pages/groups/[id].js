import Link from 'next/link';
import { useRouter } from 'next/router';
import { useCallback, useEffect, useState } from 'react';
import CycleProgress from '../../components/CycleProgress';
import { useWallet } from '../../context/WalletContext';
import {
  addMember,
  contribute,
  formatStroopsToXlm,
  getExplorerTxUrl,
  getGroupMembers,
  getGroupStatus,
  pauseGroup,
  prepareTx,
  refundCycle,
  shortenAddress,
  submitSignedTx,
  triggerPayout,
  unpauseGroup,
} from '../../lib/api';
import { isValidStellarAddress } from '../../lib/wallet';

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
  const [newMemberAddress, setNewMemberAddress] = useState('');
  const [adminKeyInput, setAdminKeyInput] = useState('');
  const [copiedId, setCopiedId] = useState(false);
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

  async function handlePreparedWalletAction(actionName, extraParams, successLabel) {
    if (!publicKey || !group) return;
    setBusy(true);
    setError('');
    setActionMsg('');
    try {
      const prepared = await prepareTx({
        action: actionName,
        groupId: group.id,
        ...extraParams,
      });
      const signedXdr = await signXdr(prepared.xdr, prepared.networkPassphrase);
      const res = await submitSignedTx({
        action: actionName,
        groupId: group.id,
        ...extraParams,
        signedXdr,
      });
      setActionMsg(`${successLabel} Tx: ${res.txHash || 'submitted'}`);
      await loadGroup();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  function handleCopyId() {
    if (!group || typeof navigator === 'undefined' || !navigator.clipboard) return;
    navigator.clipboard.writeText(group.id);
    setCopiedId(true);
    setTimeout(() => setCopiedId(false), 2000);
  }

  async function runAdminAction(actionName, apiFn, successLabel) {
    if (!group) return;
    const actor = publicKey || adminKeyInput.trim();
    if (!actor) {
      setError('Connect the admin wallet or enter the admin public key.');
      return;
    }
    setBusy(true);
    setError('');
    setActionMsg('');
    try {
      const res = await apiFn(group.id, { adminPublicKey: actor });
      if (res.requiresSignature && res.xdr) {
        const signedXdr = await signXdr(res.xdr, res.networkPassphrase);
        const submitted = await submitSignedTx({
          action: actionName,
          groupId: group.id,
          adminPublicKey: actor,
          signedXdr,
        });
        setActionMsg(`${successLabel} Tx: ${submitted.txHash}`);
      } else {
        setActionMsg(`${successLabel} Tx: ${res.txHash}`);
      }
      await loadGroup();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleAddMember(e) {
    e.preventDefault();
    const addr = newMemberAddress.trim();
    if (!isValidStellarAddress(addr)) {
      setError('Please enter a valid Stellar public key (G...).');
      return;
    }
    setBusy(true);
    setError('');
    setActionMsg('');
    try {
      await addMember(group.id, addr);
      setNewMemberAddress('');
      setActionMsg(`Added member ${shortenAddress(addr)} to the circle.`);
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

  async function handlePreparedWalletAction(actionName, extraParams, successLabel) {
    if (!publicKey || !group) return;
    setBusy(true);
    setError('');
    setActionMsg('');
    try {
      const prepared = await prepareTx({
        action: actionName,
        groupId: group.id,
        ...extraParams,
      });
      const signedXdr = await signXdr(prepared.xdr, prepared.networkPassphrase);
      const res = await submitSignedTx({
        action: actionName,
        groupId: group.id,
        ...extraParams,
        signedXdr,
      });
      setActionMsg(`${successLabel} Tx: ${res.txHash || 'submitted'}`);
      await loadGroup();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  function handleCopyId() {
    if (!group || typeof navigator === 'undefined' || !navigator.clipboard) return;
    navigator.clipboard.writeText(group.id);
    setCopiedId(true);
    setTimeout(() => setCopiedId(false), 2000);
  }

  async function runAdminAction(actionName, apiFn, successLabel) {
    if (!group) return;
    const actor = publicKey || adminKeyInput.trim();
    if (!actor) {
      setError('Connect the admin wallet or enter the admin public key.');
      return;
    }
    setBusy(true);
    setError('');
    setActionMsg('');
    try {
      const res = await apiFn(group.id, { adminPublicKey: actor });
      if (res.requiresSignature && res.xdr) {
        const signedXdr = await signXdr(res.xdr, res.networkPassphrase);
        const submitted = await submitSignedTx({
          action: actionName,
          groupId: group.id,
          adminPublicKey: actor,
          signedXdr,
        });
        setActionMsg(`${successLabel} Tx: ${submitted.txHash}`);
      } else {
        setActionMsg(`${successLabel} Tx: ${res.txHash}`);
      }
      await loadGroup();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleAddMember(e) {
    e.preventDefault();
    const addr = newMemberAddress.trim();
    if (!isValidStellarAddress(addr)) {
      setError('Please enter a valid Stellar public key (G...).');
      return;
    }
    setBusy(true);
    setError('');
    setActionMsg('');
    try {
      await addMember(group.id, addr);
      setNewMemberAddress('');
      setActionMsg(`Added member ${shortenAddress(addr)} to the circle.`);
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

  async function handlePreparedWalletAction(actionName, extraParams, successLabel) {
    if (!publicKey || !group) return;
    setBusy(true);
    setError('');
    setActionMsg('');
    try {
      const prepared = await prepareTx({
        action: actionName,
        groupId: group.id,
        ...extraParams,
      });
      const signedXdr = await signXdr(prepared.xdr, prepared.networkPassphrase);
      const res = await submitSignedTx({
        action: actionName,
        groupId: group.id,
        ...extraParams,
        signedXdr,
      });
      setActionMsg(`${successLabel} Tx: ${res.txHash || 'submitted'}`);
      await loadGroup();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  function handleCopyId() {
    if (!group || typeof navigator === 'undefined' || !navigator.clipboard) return;
    navigator.clipboard.writeText(group.id);
    setCopiedId(true);
    setTimeout(() => setCopiedId(false), 2000);
  }

  async function runAdminAction(actionName, apiFn, successLabel) {
    if (!group) return;
    const actor = publicKey || adminKeyInput.trim();
    if (!actor) {
      setError('Connect the admin wallet or enter the admin public key.');
      return;
    }
    setBusy(true);
    setError('');
    setActionMsg('');
    try {
      const res = await apiFn(group.id, { adminPublicKey: actor });
      if (res.requiresSignature && res.xdr) {
        const signedXdr = await signXdr(res.xdr, res.networkPassphrase);
        const submitted = await submitSignedTx({
          action: actionName,
          groupId: group.id,
          adminPublicKey: actor,
          signedXdr,
        });
        setActionMsg(`${successLabel} Tx: ${submitted.txHash}`);
      } else {
        setActionMsg(`${successLabel} Tx: ${res.txHash}`);
      }
      await loadGroup();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleAddMember(e) {
    e.preventDefault();
    const addr = newMemberAddress.trim();
    if (!isValidStellarAddress(addr)) {
      setError('Please enter a valid Stellar public key (G...).');
      return;
    }
    setBusy(true);
    setError('');
    setActionMsg('');
    try {
      await addMember(group.id, addr);
      setNewMemberAddress('');
      setActionMsg(`Added member ${shortenAddress(addr)} to the circle.`);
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
          <div className="flex items-center gap-2 mt-1">
            <p className="text-xs font-mono text-gray-400">{group.id}</p>
            <button
              type="button"
              onClick={handleCopyId}
              className="text-xs px-2 py-0.5 rounded border border-gray-200 text-gray-500 hover:bg-gray-50"
            >
              {copiedId ? 'Copied!' : 'Copy ID'}
            </button>
          </div>
        </div>

        <span
          className={`self-start sm:self-center text-xs font-semibold px-3 py-1.5 rounded-full capitalize ${
            group.status === 'active'
              ? 'bg-green-100 text-green-700'
              : group.status === 'paused'
                ? 'bg-amber-100 text-amber-800'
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
        isCycleOverdue={Boolean(group.isCycleOverdue)}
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

          {walletMode === 'freighter' && publicKey && group.contractGroupId && (
            <div className="flex flex-wrap gap-2 pt-2">
              <button
                onClick={() =>
                  handlePreparedWalletAction(
                    'deposit_collateral',
                    { memberPublicKey: publicKey },
                    'Collateral deposited!',
                  )
                }
                disabled={busy}
                className="bg-amber-600 text-white px-4 py-2 rounded-lg text-xs font-semibold hover:bg-amber-700 transition disabled:opacity-40"
              >
                Deposit Collateral
              </button>
              {group.isCycleOverdue &&
                group.members
                  .filter((m) => !group.contributedThisCycle.includes(m))
                  .map((defaulter) => (
                    <div key={defaulter} className="flex gap-1.5">
                      <button
                        onClick={() =>
                          handlePreparedWalletAction(
                            'slash_defaulter',
                            { callerPublicKey: publicKey, defaulterPublicKey: defaulter },
                            `Slashed ${shortenAddress(defaulter)}!`,
                          )
                        }
                        disabled={busy}
                        className="bg-rose-600 text-white px-3 py-2 rounded-lg text-xs font-semibold hover:bg-rose-700 transition disabled:opacity-40"
                      >
                        Slash {shortenAddress(defaulter)}
                      </button>
                      <button
                        onClick={() =>
                          handlePreparedWalletAction(
                            'evict_defaulter',
                            { callerPublicKey: publicKey, defaulterPublicKey: defaulter },
                            `Evicted ${shortenAddress(defaulter)}!`,
                          )
                        }
                        disabled={busy}
                        className="bg-gray-800 text-white px-3 py-2 rounded-lg text-xs font-semibold hover:bg-gray-900 transition disabled:opacity-40"
                      >
                        Evict {shortenAddress(defaulter)}
                      </button>
                    </div>
                  ))}
            </div>
          )}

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

      {/* Completed Group Collateral Withdrawal */}
      {group.status === 'completed' && walletMode === 'freighter' && publicKey && group.contractGroupId && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-5 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-emerald-900">
              Circle Completed — Withdraw Collateral &amp; Yield
            </h2>
            <p className="text-xs text-emerald-700">
              Claim your remaining collateral plus any accrued yield vault returns.
            </p>
          </div>
          <button
            onClick={() =>
              handlePreparedWalletAction(
                'withdraw_collateral',
                { memberPublicKey: publicKey },
                'Collateral withdrawn!',
              )
            }
            disabled={busy}
            className="bg-emerald-600 text-white px-4 py-2 rounded-lg text-xs font-semibold hover:bg-emerald-700 transition disabled:opacity-40"
          >
            Withdraw Collateral
          </button>
        </div>
      )}

      {/* Admin Lifecycle Controls */}
      {group.status !== 'completed' && (
        <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <h2 className="text-lg font-semibold text-gray-900">
                Admin Controls
              </h2>
              <p className="text-xs text-gray-500">
                Admin:{' '}
                <span className="font-mono text-gray-700">
                  {shortenAddress(group.admin)}
                </span>
                {publicKey && publicKey === group.admin && (
                  <span className="ml-2 text-green-700 font-medium">
                    (Connected)
                  </span>
                )}
              </p>
            </div>
          </div>

          {!publicKey && (
            <input
              type="text"
              value={adminKeyInput}
              onChange={(e) => setAdminKeyInput(e.target.value)}
              placeholder={`Admin Public Key (${shortenAddress(group.admin)})`}
              className="w-full border border-gray-300 rounded-lg px-3 py-2 text-xs font-mono bg-white"
            />
          )}

          <div className="flex flex-wrap gap-3">
            {group.status === 'active' ? (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  runAdminAction('pause', pauseGroup, 'Circle paused.')
                }
                className="px-4 py-2 rounded-lg text-xs font-semibold border border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 transition disabled:opacity-40"
              >
                Pause Circle
              </button>
            ) : (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  runAdminAction('unpause', unpauseGroup, 'Circle resumed.')
                }
                className="px-4 py-2 rounded-lg text-xs font-semibold border border-green-300 bg-green-50 text-green-800 hover:bg-green-100 transition disabled:opacity-40"
              >
                Resume Circle
              </button>
            )}

            <button
              type="button"
              disabled={busy || !group.isCycleOverdue}
              title={
                group.isCycleOverdue
                  ? 'Refund all current-cycle contributions'
                  : 'Available after the cycle deadline passes'
              }
              onClick={() =>
                runAdminAction('refund', refundCycle, 'Cycle refunded.')
              }
              className="px-4 py-2 rounded-lg text-xs font-semibold border border-red-300 bg-red-50 text-red-700 hover:bg-red-100 transition disabled:opacity-40 disabled:cursor-not-allowed"
            >
              Refund Overdue Cycle
            </button>
          </div>
          {!group.isCycleOverdue && (
            <p className="text-xs text-gray-400">
              Cycle refund becomes available after {group.nextPayoutDate}.
            </p>
          )}
        </div>
      )}

      {/* Members */}
      <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-6 space-y-4">
        <h2 className="text-lg font-semibold text-gray-900">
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

        {group.status === 'active' &&
          group.currentCycle === 1 &&
          group.contributedThisCycle.length === 0 && (
            <form
              onSubmit={handleAddMember}
              className="pt-4 border-t border-gray-100 flex flex-col sm:flex-row gap-2"
            >
              <input
                type="text"
                value={newMemberAddress}
                onChange={(e) => setNewMemberAddress(e.target.value)}
                placeholder="Add new member public key (G...)"
                className="flex-1 border border-gray-300 rounded-lg px-3 py-2 text-xs font-mono bg-white"
              />
              <button
                type="submit"
                disabled={busy || !newMemberAddress.trim()}
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-indigo-600 text-white hover:bg-indigo-700 transition disabled:opacity-40"
              >
                + Add Member
              </button>
            </form>
          )}
      </div>

      {/* Payout Order Queue */}
      {Array.isArray(group.recipientQueue) && group.recipientQueue.length > 0 && (
        <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-6">
          <h2 className="text-lg font-semibold text-gray-900 mb-3">
            Remaining Payout Queue ({group.recipientQueue.length})
          </h2>
          <ol className="space-y-2 text-xs">
            {group.recipientQueue.map((addr, idx) => (
              <li
                key={addr}
                className="flex items-center justify-between p-2.5 rounded-lg bg-gray-50"
              >
                <span className="font-semibold text-indigo-700">
                  #{idx + 1} {idx === 0 ? '(Next)' : ''}
                </span>
                <span className="font-mono text-gray-700 break-all">{addr}</span>
              </li>
            ))}
          </ol>
        </div>
      )}

      {/* Transaction History */}
      {Array.isArray(group.transactions) && group.transactions.length > 0 && (
        <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-6">
          <h2 className="text-lg font-semibold text-gray-900 mb-4">
            Transaction History
          </h2>
          <div className="space-y-2 text-xs">
            {group.transactions.map((tx, idx) => {
              const explorerUrl = getExplorerTxUrl(tx.txHash);
              return (
                <div
                  key={idx}
                  className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-lg bg-gray-50"
                >
                  <span className="font-semibold capitalize text-gray-800">
                    {tx.type} (Cycle {tx.cycle})
                  </span>
                  <span className="font-mono text-gray-600">
                    {shortenAddress(tx.member || tx.recipient || tx.admin)}
                    {tx.amount > 0 ? ` • ${formatStroopsToXlm(tx.amount)} XLM` : ''}
                  </span>
                  {explorerUrl ? (
                    <a
                      href={explorerUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-mono text-indigo-600 hover:underline truncate max-w-[200px]"
                    >
                      {tx.txHash}
                    </a>
                  ) : (
                    <span className="font-mono text-gray-400 truncate max-w-[200px]">
                      {tx.txHash}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
