import { useEffect, useState } from 'react';
import { api } from '../api/client';
import CountUp from '../components/CountUp';
import type { ImpactMetrics } from '../types';

export default function ImpactPage() {
  const [metrics, setMetrics] = useState<ImpactMetrics | null>(null);

  useEffect(() => {
    api.getImpact().then(setMetrics);
  }, []);

  if (!metrics) {
    return (
      <main className="px-6 md:px-8 pb-10">
        <div className="surface-card p-6 text-xs" style={{ color: 'var(--text-secondary)' }}>
          Calculating mass-balance recovery metrics...
        </div>
      </main>
    );
  }

  const cards = [
    { label: 'Total Listed Quantity', val: metrics.total_listed_kg, note: 'Submitted & active industrial lots' },
    { label: 'Pending Verification', val: metrics.pending_verification_kg, note: 'Awaiting human QA verifier' },
    { label: 'Reserved Quantity', val: metrics.reserved_kg, note: 'Offer accepted, awaiting pickup' },
    { label: 'Collected Quantity', val: metrics.collected_kg, note: 'Recorded by recovery collector' },
    { label: 'Received Quantity', val: metrics.received_kg, note: 'Delivered to buying facility' },
    { label: 'Accepted Quantity', val: metrics.accepted_kg, note: 'Passed buyer intake inspection' },
  ];

  return (
    <main className="px-6 md:px-8 pb-10 space-y-5">
      <div className="grid md:grid-cols-2 gap-4">
        <div
          className="rounded-2xl p-6 text-white animate-enter delay-1 space-y-2 shadow-lg"
          style={{ background: 'linear-gradient(145deg, #166e46 0%, #0e4c30 100%)' }}
        >
          <div className="text-xs uppercase tracking-wider text-emerald-200 font-semibold">
            Evidence-Backed Outcome
          </div>
          <div className="text-3xl font-bold">
            <CountUp target={Math.round(metrics.verified_reuse_kg)} suffix=" kg" />
          </div>
          <div className="text-sm font-semibold">Verified Reuse Quantity</div>
          <p className="text-xs text-emerald-100/90">
            Strictly counted only after buyer receipt confirmation, reuse evidence submission, and authorized reviewer approval.
          </p>
        </div>

        <div className="surface-card p-6 animate-enter delay-2 space-y-2">
          <div className="text-xs uppercase tracking-wider text-amber-700 dark:text-amber-400 font-semibold">
            Pipeline Estimate (Unverified Reuse)
          </div>
          <div className="text-3xl font-bold">
            <CountUp target={Math.round(metrics.estimated_diversion_kg)} suffix=" kg" />
          </div>
          <div className="text-sm font-semibold">Estimated Diversion</div>
          <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
            Verified or in-flight material lots not yet backed by final reuse verification evidence. Kept strictly separate from Verified Reuse.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
        {cards.map((c, idx) => (
          <div key={c.label} className={`surface-card p-4 animate-enter delay-${(idx % 4) + 1}`}>
            <div className="text-xl font-bold">
              <CountUp target={Math.round(c.val)} suffix=" kg" />
            </div>
            <div className="text-xs font-semibold mt-1">{c.label}</div>
            <div className="text-[11px] mt-0.5" style={{ color: 'var(--text-secondary)' }}>
              {c.note}
            </div>
          </div>
        ))}
      </div>

      <div className="surface-card p-5 text-xs space-y-1.5">
        <div className="font-semibold">Methodology & Integrity Notice</div>
        <p style={{ color: 'var(--text-secondary)' }}>{metrics.conversion_note}</p>
      </div>
    </main>
  );
}
