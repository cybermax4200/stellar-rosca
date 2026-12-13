export default function CycleProgress({
  currentCycle = 1,
  totalCycles = 1,
  nextPayoutDate = null,
  status = 'active',
  isCycleOverdue = false,
}) {
  const safeTotal = Math.max(totalCycles, 1);
  const completedCycles =
    status === 'completed' ? safeTotal : Math.max(currentCycle - 1, 0);
  const progress = Math.min((completedCycles / safeTotal) * 100, 100);
  const barColor = status === 'paused' ? 'bg-amber-500' : 'bg-indigo-600';

  return (
    <div className="bg-white rounded-xl shadow-sm p-6 border border-gray-100">
      <div className="flex items-center justify-between mb-2 text-sm">
        <span className="font-medium text-gray-700">
          {status === 'completed'
            ? `All ${safeTotal} cycles completed`
            : status === 'paused'
              ? `Cycle ${Math.min(currentCycle, safeTotal)} of ${safeTotal} (Paused)`
              : `Cycle ${Math.min(currentCycle, safeTotal)} of ${safeTotal}`}
        </span>
        <span className="text-gray-500 font-medium">{Math.round(progress)}%</span>
      </div>
      <div className="w-full bg-gray-200 rounded-full h-2.5 mb-3">
        <div
          className={`${barColor} h-2.5 rounded-full transition-all`}
          style={{ width: `${progress}%` }}
        />
      </div>
      {nextPayoutDate && status !== 'completed' && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-gray-500">
          <span>
            Target cycle deadline: <span className="font-medium">{nextPayoutDate}</span>
          </span>
          {isCycleOverdue && (
            <span className="px-2 py-0.5 rounded-full bg-red-100 text-red-700 font-medium">
              Overdue — eligible for cycle refund
            </span>
          )}
        </div>
      )}
    </div>
  );
}
