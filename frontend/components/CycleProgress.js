export default function CycleProgress({
  currentCycle = 1,
  totalCycles = 1,
  nextPayoutDate = null,
  status = 'active',
}) {
  const safeTotal = Math.max(totalCycles, 1);
  const completedCycles =
    status === 'completed' ? safeTotal : Math.max(currentCycle - 1, 0);
  const progress = Math.min((completedCycles / safeTotal) * 100, 100);

  return (
    <div className="bg-white rounded-xl shadow-sm p-6 border border-gray-100">
      <div className="flex items-center justify-between mb-2 text-sm">
        <span className="font-medium text-gray-700">
          {status === 'completed'
            ? `All ${safeTotal} cycles completed`
            : `Cycle ${Math.min(currentCycle, safeTotal)} of ${safeTotal}`}
        </span>
        <span className="text-gray-500 font-medium">{Math.round(progress)}%</span>
      </div>
      <div className="w-full bg-gray-200 rounded-full h-2.5 mb-3">
        <div
          className="bg-indigo-600 h-2.5 rounded-full transition-all"
          style={{ width: `${progress}%` }}
        />
      </div>
      {nextPayoutDate && status !== 'completed' && (
        <p className="text-xs text-gray-500">
          Target cycle deadline: <span className="font-medium">{nextPayoutDate}</span>
        </p>
      )}
    </div>
  );
}
