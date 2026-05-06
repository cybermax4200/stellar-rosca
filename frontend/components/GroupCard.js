// TODO: Replace hardcoded values with real props once backend integration is wired up.
// Props: groupId, members, contributionAmount, currentCycle, status

export default function GroupCard({
  groupId = 'abc-123',
  members = ['GABC...', 'GDEF...', 'GHIJ...'],
  contributionAmount = 10,
  currentCycle = 1,
  status = 'active',
}) {
  return (
    <div className="bg-white rounded-xl shadow-sm p-6 border border-gray-100">
      <div className="flex items-center justify-between mb-4">
        <span className="text-xs text-gray-400 font-mono">{groupId}</span>
        <span className={`text-xs font-semibold px-2 py-1 rounded-full ${
          status === 'active' ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'
        }`}>
          {status}
        </span>
      </div>
      <div className="text-sm text-gray-600 space-y-1">
        <p><span className="font-medium">Members:</span> {members.length}</p>
        <p><span className="font-medium">Contribution:</span> {contributionAmount} XLM</p>
        <p><span className="font-medium">Cycle:</span> {currentCycle}</p>
      </div>
    </div>
  )
}
