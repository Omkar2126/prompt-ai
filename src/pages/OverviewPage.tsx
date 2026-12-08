import { CheckCircle2, IndianRupee, PackagePlus, ShieldCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import CountUp from '../components/CountUp';
import type { ChecklistItem, CustodyEvent, ImpactMetrics, ScrapLot } from '../types';

interface OverviewPageProps {
  counterKey: number;
}

const MONTHS = ['Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const INITIAL_CHECKLIST: ChecklistItem[] = [
  { id: 1, title: 'Company A uploads scrap lot & photos', meta: 'Step 1 · Releasing company', done: true },
  { id: 2, title: 'Tester verifies grade, purity & uploads report', meta: 'Step 2 · Quality verification', done: false },
  { id: 3, title: 'Company B reviews verified specs & claims lot', meta: 'Step 3 · Buyer claim', done: false },
];

export default function OverviewPage({ counterKey }: OverviewPageProps) {
  const navigate = useNavigate();
  const [metrics, setMetrics] = useState<ImpactMetrics | null>(null);
  const [pendingLot, setPendingLot] = useState<ScrapLot | null>(null);
  const [recentEvents, setRecentEvents] = useState<CustodyEvent[]>([]);
  const [todos, setTodos] = useState<ChecklistItem[]>(INITIAL_CHECKLIST);

  useEffect(() => {
    api
      .getDashboard()
      .then((res) => {
        setMetrics(res.metrics);
        setPendingLot(res.pending_lots[0] || null);
        setRecentEvents(res.recent_events || []);
      })
      .catch(() => {
        // Fallback handled gracefully
      });
  }, [counterKey]);

  const toggleTodo = (id: number) => {
    setTodos((prev) => prev.map((t) => (t.id === id ? { ...t, done: !t.done } : t)));
  };

  const kpiCards = [
    {
      Icon: PackagePlus,
      target: Math.round(metrics?.total_listed_kg ?? 1880),
      suffix: ' kg',
      label: 'Scrap uploaded',
      meta: 'By releasing companies',
      delay: 'delay-1',
    },
    {
      Icon: ShieldCheck,
      target: Math.round((metrics?.verified_reuse_kg ?? 0) + (metrics?.estimated_diversion_kg ?? 0)) || 1570,
      suffix: ' kg',
      label: 'Tester verified',
      meta: 'Specs & purity checked',
      delay: 'delay-2',
    },
    {
      Icon: CheckCircle2,
      target: metrics?.claimed_lots_count ?? 1,
      suffix: '',
      label: 'Claimed by buyers',
      meta: 'Ready for dispatch',
      delay: 'delay-3',
    },
    {
      Icon: IndianRupee,
      target: Math.round(metrics?.bridge_value_inr ?? 142600),
      prefix: '₹',
      label: 'Bridge value',
      meta: 'Verified lot transfers',
      delay: 'delay-4',
    },
  ];

  return (
    <main className="px-6 md:px-8 pb-10 space-y-5">
      {/* Row 1: 4 KPI Cards + Active Lot Verification Green Card */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <div className="xl:col-span-8 grid grid-cols-2 sm:grid-cols-4 gap-4">
          {kpiCards.map(({ Icon, target, prefix, suffix, label, meta, delay }) => (
            <div key={label} className={`surface-card p-5 animate-enter ${delay} flex flex-col justify-between`}>
              <div className="w-8 h-8 rounded-lg subtle-box flex items-center justify-center mb-4">
                <Icon className="w-4 h-4 text-emerald-500" />
              </div>
              <div>
                <div className="text-2xl font-bold tracking-tight">
                  <CountUp target={target} prefix={prefix} suffix={suffix} triggerKey={counterKey} />
                </div>
                <div className="text-xs font-medium mt-1">{label}</div>
                <div className="text-[11px] mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                  {meta}
                </div>
              </div>
            </div>
          ))}
        </div>

        <div
          className="xl:col-span-4 rounded-2xl p-5 text-white flex flex-col justify-between animate-enter delay-3 shadow-lg"
          style={{ background: 'linear-gradient(145deg, #166e46 0%, #0e4c30 100%)' }}
        >
          <div className="flex items-start justify-between">
            <div>
              <div className="text-sm font-semibold">Active Lot Verification</div>
              <div className="text-xs text-emerald-200 mt-0.5">
                {pendingLot ? `${pendingLot.title} (${pendingLot.id})` : 'Copper Pipe & Wire Batch #CP-04'}
              </div>
            </div>
            <span className="px-2.5 py-1 rounded-full text-[11px] font-medium bg-white/15 text-emerald-100">
              Tester Ready
            </span>
          </div>

          <div className="my-4 bg-black/25 rounded-xl p-3.5 text-center border border-white/10">
            <div className="text-[11px] text-emerald-200 uppercase tracking-wider">Scrap Composition</div>
            <div className="text-sm font-semibold mt-0.5">
              {pendingLot ? `${pendingLot.category} · ${pendingLot.subtype} (${pendingLot.quantity_kg} kg)` : 'Copper + Aluminium Frames + Steel Coil'}
            </div>
          </div>

          <button
            type="button"
            onClick={() => navigate('/verification')}
            className="w-full py-2.5 rounded-xl bg-white text-emerald-950 font-semibold text-xs hover:bg-emerald-50 transition cursor-pointer"
          >
            Open Tester Verification Queue
          </button>
        </div>
      </div>

      {/* Row 2: Triage/Confidence + Chart + Checklist */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <div className="xl:col-span-3 space-y-4">
          <div className="surface-card p-5 animate-enter delay-4">
            <div className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
              AI + Tester Triage
            </div>
            <div className="flex items-baseline gap-2 mt-2">
              <span className="text-3xl font-bold">100%</span>
              <span
                className="text-[11px] px-2 py-0.5 rounded-full font-medium"
                style={{ background: 'var(--accent-mint)', color: '#16a34a' }}
              >
                Human Sign-Off
              </span>
            </div>
            <div className="text-[11px] mt-3" style={{ color: 'var(--text-secondary)' }}>
              Every scrap upload is AI-screened & human-verified before buyers can claim
            </div>
          </div>

          <div className="surface-card p-5 animate-enter delay-5">
            <div className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
              Turn Industrial Waste Into Reusable Value
            </div>
            <div className="flex items-baseline gap-2 mt-2">
              <span className="text-3xl font-bold">4-Role</span>
              <span
                className="text-[11px] px-2 py-0.5 rounded-full font-medium"
                style={{ background: 'var(--accent-mint)', color: '#16a34a' }}
              >
                Chain of Custody
              </span>
            </div>
            <div className="text-[11px] mt-3" style={{ color: 'var(--text-secondary)' }}>
              Generator → Verifier → Buyer & Collector → Verified Reuse
            </div>
          </div>
        </div>

        <div className="xl:col-span-5 surface-card p-5 animate-enter delay-4 flex flex-col justify-between">
          <div className="flex items-start justify-between">
            <div>
              <div className="text-sm font-semibold">Verified Reuse & Diversion</div>
              <div className="flex items-center gap-2 mt-1">
                <span className="text-lg font-bold">
                  {Math.round((metrics?.verified_reuse_kg ?? 800) + (metrics?.estimated_diversion_kg ?? 770)).toLocaleString()} kg
                </span>
                <span
                  className="text-[11px] px-2 py-0.5 rounded-full font-medium"
                  style={{ background: 'var(--accent-mint)', color: '#16a34a' }}
                >
                  {Math.round(metrics?.verified_reuse_kg ?? 800)} kg verified reuse
                </span>
              </div>
            </div>
            <span className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
              Last 6 months
            </span>
          </div>

          <div className="mt-4 relative h-44 w-full">
            <svg viewBox="0 0 400 150" className="w-full h-full overflow-visible">
              <defs>
                <linearGradient id="areaGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#2dd485" stopOpacity="0.28" />
                  <stop offset="100%" stopColor="#2dd485" stopOpacity="0.0" />
                </linearGradient>
              </defs>
              <line x1="0" y1="30" x2="400" y2="30" stroke="currentColor" strokeOpacity="0.08" />
              <line x1="0" y1="75" x2="400" y2="75" stroke="currentColor" strokeOpacity="0.08" />
              <line x1="0" y1="120" x2="400" y2="120" stroke="currentColor" strokeOpacity="0.08" />
              <path
                d="M 10 112 C 65 92, 95 76, 145 80 C 195 85, 225 44, 275 48 C 325 54, 355 24, 390 16 L 390 135 L 10 135 Z"
                fill="url(#areaGrad)"
              />
              <path
                className="chart-path"
                d="M 10 112 C 65 92, 95 76, 145 80 C 195 85, 225 44, 275 48 C 325 54, 355 24, 390 16"
                fill="none"
                stroke="var(--chart-line)"
                strokeWidth="2.5"
                strokeLinecap="round"
              />
              <circle cx="390" cy="16" r="4.5" fill="#2dd485" stroke="#0c0e0d" strokeWidth="1.5" />
            </svg>
            <div className="flex justify-between text-[10px] px-1 mt-1" style={{ color: 'var(--text-secondary)' }}>
              {MONTHS.map((month) => (
                <span key={month}>{month}</span>
              ))}
            </div>
          </div>
        </div>

        <div className="xl:col-span-4 surface-card p-5 animate-enter delay-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-3">
              <span className="text-sm font-semibold">Bridge Checklist</span>
              <span className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                Click to toggle
              </span>
            </div>
            <div className="space-y-2.5">
              {todos.map((todo) => (
                <div
                  key={todo.id}
                  onClick={() => toggleTodo(todo.id)}
                  className="subtle-box p-3 flex items-center gap-3 cursor-pointer hover:border-emerald-500/40"
                >
                  <div
                    className={`w-4 h-4 rounded-md border flex items-center justify-center transition ${
                      todo.done ? 'bg-emerald-600 border-emerald-600 text-white' : 'border-slate-500'
                    }`}
                  >
                    {todo.done ? '✓' : ''}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className={`text-xs font-medium truncate ${todo.done ? 'line-through opacity-50' : ''}`}>
                      {todo.title}
                    </div>
                    <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                      {todo.meta}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => navigate('/marketplace')}
              className="py-2 rounded-xl subtle-box text-xs font-medium hover:opacity-90 transition cursor-pointer"
            >
              Marketplace →
            </button>
            <button
              type="button"
              onClick={() => navigate('/login')}
              className="py-2 rounded-xl text-xs font-semibold text-white hover:opacity-95 transition cursor-pointer"
              style={{ background: 'var(--accent-green)' }}
            >
              Demo Sign In →
            </button>
          </div>
        </div>
      </div>

      {/* Row 3: Live Chain-of-Custody Snapshot */}
      <div className="surface-card p-5 animate-enter delay-5 space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold">Recent Chain-of-Custody Events</h2>
            <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
              Append-only industrial material audit feed across all 4 roles
            </p>
          </div>
          <button
            type="button"
            onClick={() => navigate('/traceability')}
            className="text-xs font-medium px-3 py-1.5 rounded-xl subtle-box cursor-pointer"
          >
            View Full Timeline →
          </button>
        </div>

        <div className="grid md:grid-cols-2 gap-2.5 text-xs">
          {recentEvents.slice(0, 4).map((ev) => (
            <div key={ev.id} className="subtle-box p-3 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="font-semibold">
                  {ev.event_type} · <span className="text-emerald-500">{ev.lot_id}</span>
                </div>
                <div className="truncate mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                  {ev.summary}
                </div>
              </div>
              <span className="text-[11px] shrink-0 capitalize" style={{ color: 'var(--text-secondary)' }}>
                {ev.actor_role}
              </span>
            </div>
          ))}
        </div>
      </div>
    </main>
  );
}
