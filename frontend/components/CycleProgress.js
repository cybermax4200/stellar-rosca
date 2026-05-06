// TODO: Replace hardcoded values with real props once backend integration is wired up.
// Props: currentCycle, totalCycles, nextPayoutDate

export default function CycleProgress({
  currentCycle = 2,
  totalCycles = 5,
  nextPayoutDate = '2026-05-15',
}) {
  const progress = (currentCycle / totalCycles) * 100

  return (
    <div className="bg-white rounded-xl shadow-sm p-6 border border-gray-100">
      <div className="flex items-center justify-between mb-2 text-sm">
        <span className="text-gray-600">Cycle {currentCycle} of {totalCycles}</span>
        <span className="text-gray-400">{Math.round(progress)}%</span>
      </div>
      <div className="w-full bg-gray-200 rounded-full h-2 mb-4">
        <div
          className="bg-indigo-600 h-2 rounded-full transition-all"
          style={{ width: `${progress}%` }}
        />
      </div>
      <p className="text-xs text-gray-400">Next payout: {nextPayoutDate}</p>
    </div>
  )
}
