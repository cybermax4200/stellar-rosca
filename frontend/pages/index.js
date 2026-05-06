import Link from 'next/link'

export default function Home() {
  return (
    <div className="min-h-screen bg-white text-gray-900 flex flex-col">
      {/* Nav */}
      <nav className="flex items-center justify-between px-8 py-4 border-b border-gray-100">
        <span className="text-xl font-bold tracking-tight text-indigo-600">stellar-rosca</span>
        <Link href="/dashboard">
          <button className="bg-indigo-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-indigo-700 transition">
            Launch App
          </button>
        </Link>
      </nav>

      {/* Hero */}
      <section className="flex flex-col items-center justify-center text-center px-6 py-24 flex-1">
        <h1 className="text-5xl font-extrabold tracking-tight text-gray-900 mb-4">
          Savings circles, on-chain.
        </h1>
        <p className="text-lg text-gray-500 max-w-xl mb-10">
          A ROSCA is a group savings model where members pool funds each cycle and one member receives the full pot — now trustless and transparent on Stellar.
        </p>
        <div className="flex gap-4">
          <Link href="/create-group">
            <button className="bg-indigo-600 text-white px-6 py-3 rounded-lg font-semibold hover:bg-indigo-700 transition">
              Create a Circle
            </button>
          </Link>
          <button className="border border-gray-300 text-gray-700 px-6 py-3 rounded-lg font-semibold hover:bg-gray-50 transition">
            View Demo
          </button>
        </div>
      </section>

      {/* How it works */}
      <section className="bg-gray-50 px-8 py-16">
        <h2 className="text-2xl font-bold text-center mb-12">How it works</h2>
        <div className="max-w-4xl mx-auto grid grid-cols-1 md:grid-cols-3 gap-8">
          {[
            { icon: '💰', title: 'Form a group', desc: 'Invite members and set the contribution amount and cycle duration.' },
            { icon: '🔄', title: 'Contribute each cycle', desc: 'Every member deposits their share into the shared group treasury.' },
            { icon: '🎯', title: 'Receive your payout', desc: 'One member receives the full pot each cycle until everyone has been paid.' },
          ].map((step, i) => (
            <div key={i} className="bg-white rounded-xl p-6 shadow-sm text-center">
              <div className="text-4xl mb-4">{step.icon}</div>
              <h3 className="font-semibold text-lg mb-2">{step.title}</h3>
              <p className="text-gray-500 text-sm">{step.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Footer */}
      <footer className="text-center py-6 text-sm text-gray-400 border-t border-gray-100">
        Built on Stellar • Open Source • MIT License
      </footer>
    </div>
  )
}
