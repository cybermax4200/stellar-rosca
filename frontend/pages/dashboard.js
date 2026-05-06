// TODO: Will fetch from GET /api/groups/:id/status

export default function Dashboard() {
  return (
    <div className="min-h-screen bg-gray-50 flex items-center justify-center px-4">
      <div className="bg-white rounded-xl shadow-sm p-10 max-w-md w-full text-center">
        <h1 className="text-2xl font-bold text-gray-900 mb-3">My Circles</h1>
        <p className="text-gray-400">Connect your Stellar wallet to view your circles</p>
      </div>
    </div>
  )
}
