import Link from 'next/link';
import { formatStroopsToXlm, shortenAddress } from '../lib/api';

export default function GroupCard({ group }) {
  const {
    id,
    name,
    members = [],
    contributionAmount = 0,
    currentCycle = 1,
    totalCycles,
    status = 'active',
    recipientQueue = [],
    contributions = {},
  } = group;

  const cycles = totalCycles || members.length || 1;
  const contributedList = Array.isArray(contributions?.[currentCycle])
    ? contributions[currentCycle]
    : [];
  const nextRecipient = recipientQueue[0] || null;

  const badgeClass =
    status === 'active'
      ? 'bg-green-100 text-green-700'
      : status === 'completed'
        ? 'bg-indigo-100 text-indigo-700'
        : 'bg-yellow-100 text-yellow-700';

  return (
    <Link href={`/groups/${id}`} className="block group">
      <div className="bg-white rounded-xl shadow-sm p-6 border border-gray-100 group-hover:border-indigo-300 group-hover:shadow-md transition">
        <div className="flex items-center justify-between mb-3">
          <h3 className="font-semibold text-gray-900 truncate pr-2">
            {name || `Circle ${id.slice(0, 8)}`}
          </h3>
          <span
            className={`text-xs font-semibold px-2.5 py-1 rounded-full capitalize ${badgeClass}`}
          >
            {status}
          </span>
        </div>

        <p className="text-xs text-gray-400 font-mono mb-4 truncate">{id}</p>

        <div className="text-sm text-gray-600 space-y-1.5">
          <div className="flex justify-between">
            <span className="text-gray-500">Members</span>
            <span className="font-medium text-gray-900">{members.length}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-gray-500">Contribution</span>
            <span className="font-medium text-gray-900">
              {formatStroopsToXlm(contributionAmount)} XLM
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-gray-500">Cycle</span>
            <span className="font-medium text-gray-900">
              {Math.min(currentCycle, cycles)} / {cycles}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-gray-500">Paid this cycle</span>
            <span className="font-medium text-gray-900">
              {contributedList.length} / {members.length}
            </span>
          </div>
          {nextRecipient && (
            <div className="flex justify-between pt-1 border-t border-gray-100">
              <span className="text-gray-500">Next recipient</span>
              <span className="font-mono text-xs text-indigo-600">
                {shortenAddress(nextRecipient)}
              </span>
            </div>
          )}
        </div>
      </div>
    </Link>
  );
}
