import Link from 'next/link';
import { useRouter } from 'next/router';
import { useEffect, useState } from 'react';
import GroupCard from '../components/GroupCard';
import { useWallet } from '../context/WalletContext';
import { listGroups } from '../lib/api';

const DEMO_GROUPS = [
  {
    id: 'demo-circle-001',
    name: 'Nairobi Chama (Demo)',
    members: [
      'GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN7',
      'GBDEVU63Y6NTHJQQZIKVTC23NWLQVP3WJ2RI2OTSJTNYOIGICST6DUXR',
      'GCKFBEIYV2U22IO2BJ4KVJOIP7XPWQGZBW3W6A5L6P6V7X5N3D3DEMO1',
    ],
    contributionAmount: 100_000_000,
    cycleDurationDays: 7,
    currentCycle: 2,
    totalCycles: 3,
    status: 'active',
    recipientQueue: [
      'GBDEVU63Y6NTHJQQZIKVTC23NWLQVP3WJ2RI2OTSJTNYOIGICST6DUXR',
      'GCKFBEIYV2U22IO2BJ4KVJOIP7XPWQGZBW3W6A5L6P6V7X5N3D3DEMO1',
    ],
    contributions: {
      2: ['GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN7'],
    },
  },
];

export default function Dashboard() {
  const router = useRouter();
  const isDemo = router.query.demo === 'true';
  const { publicKey } = useWallet();

  const [groups, setGroups] = useState([]);
  const [filterMine, setFilterMine] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [usingDemoFallback, setUsingDemoFallback] = useState(false);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setError('');
      setUsingDemoFallback(false);
      try {
        const data = await listGroups(filterMine && publicKey ? publicKey : null);
        if (active) {
          setGroups(data);
        }
      } catch (err) {
        if (active) {
          if (isDemo) {
            setGroups(DEMO_GROUPS);
            setUsingDemoFallback(true);
          } else {
            setError(err.message);
          }
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [filterMine, publicKey, isDemo]);

  return (
    <div className="max-w-5xl mx-auto px-6 py-10">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-8">
        <div>
          <h1 className="text-3xl font-bold text-gray-900">Savings Circles</h1>
          <p className="text-sm text-gray-500 mt-1">
            Track contributions, cycle progress, and trigger payouts.
          </p>
        </div>

        <div className="flex items-center gap-3">
          {publicKey && (
            <button
              onClick={() => setFilterMine((v) => !v)}
              className={`px-3.5 py-2 rounded-lg text-sm font-medium border transition ${
                filterMine
                  ? 'bg-indigo-50 border-indigo-300 text-indigo-700'
                  : 'bg-white border-gray-300 text-gray-700 hover:bg-gray-50'
              }`}
            >
              {filterMine ? 'Showing: My Circles' : 'Showing: All Circles'}
            </button>
          )}
          <Link href="/create-group">
            <button className="bg-indigo-600 text-white px-4 py-2 rounded-lg text-sm font-semibold hover:bg-indigo-700 transition">
              + Create Circle
            </button>
          </Link>
        </div>
      </div>

      {usingDemoFallback && (
        <div className="mb-6 p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-sm">
          Backend API is not reachable — showing sample demo data. Start the
          backend server on port 3000 to create and manage live circles.
        </div>
      )}

      {error && (
        <div className="mb-6 p-4 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm">
          Failed to load circles: {error}
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {[1, 2, 3].map((i) => (
            <div
              key={i}
              className="h-48 bg-white rounded-xl border border-gray-100 p-6 animate-pulse"
            >
              <div className="h-4 bg-gray-200 rounded w-1/2 mb-4" />
              <div className="h-3 bg-gray-100 rounded w-3/4 mb-2" />
              <div className="h-3 bg-gray-100 rounded w-2/3" />
            </div>
          ))}
        </div>
      ) : groups.length === 0 ? (
        <div className="bg-white rounded-xl border border-gray-100 p-12 text-center">
          <h2 className="text-lg font-semibold text-gray-900 mb-2">
            No circles found
          </h2>
          <p className="text-sm text-gray-500 mb-6">
            Create your first ROSCA savings circle to get started.
          </p>
          <Link href="/create-group">
            <button className="bg-indigo-600 text-white px-5 py-2.5 rounded-lg text-sm font-semibold hover:bg-indigo-700 transition">
              Create a Circle
            </button>
          </Link>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {groups.map((group) => (
            <GroupCard key={group.id} group={group} />
          ))}
        </div>
      )}
    </div>
  );
}
