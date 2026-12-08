import { useEffect, useState } from 'react';
import { api } from '../api/client';
import type { CustodyEvent } from '../types';

export default function TraceabilityPage() {
  const [events, setEvents] = useState<CustodyEvent[]>([]);
  const [lotFilter, setLotFilter] = useState('');
  const [loading, setLoading] = useState(true);

  const loadEvents = async (lotId?: string) => {
    setLoading(true);
    try {
      const res = await api.listEvents(lotId ? { lot_id: lotId } : undefined);
      setEvents(res.events);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadEvents();
  }, []);

  const handleExportAuditJson = () => {
    const blob = new Blob([JSON.stringify(events, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `ecoloop_custody_${lotFilter.trim() || 'all'}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <main className="px-6 md:px-8 pb-10 space-y-5">
      <div className="surface-card p-5 animate-enter delay-1 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">Append-Only Chain-of-Custody Timeline</h2>
          <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
            Immutable audit log recording listing, verification, offer acceptance, collection, weight, handover, receipt, and reuse proof.
          </p>
        </div>
        <div className="flex gap-2 text-xs flex-wrap">
          <input
            aria-label="Filter custody timeline by Lot ID"
            value={lotFilter}
            onChange={(e) => setLotFilter(e.target.value)}
            placeholder="Filter by Lot ID (e.g. LOT-101)"
            className="subtle-box px-3 py-1.5"
          />
          <button
            type="button"
            onClick={() => void loadEvents(lotFilter.trim() || undefined)}
            className="px-3.5 py-1.5 rounded-xl text-white font-semibold cursor-pointer"
            style={{ background: 'var(--accent-green)' }}
          >
            Filter
          </button>
          <button
            type="button"
            onClick={handleExportAuditJson}
            disabled={events.length === 0}
            className="px-3.5 py-1.5 rounded-xl subtle-box font-medium cursor-pointer disabled:opacity-50"
          >
            Export Audit JSON
          </button>
        </div>
      </div>

      <div className="surface-card p-6 animate-enter delay-2 space-y-3">
        {loading ? (
          <div role="status" className="text-xs" style={{ color: 'var(--text-secondary)' }}>
            Loading custody events...
          </div>
        ) : events.length === 0 ? (
          <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
            No custody events found.
          </div>
        ) : (
          <div className="space-y-2.5 text-xs">
            {events.map((ev) => (
              <div key={ev.id} className="subtle-box p-3.5 flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <strong className="text-emerald-700 dark:text-emerald-400">{ev.event_type}</strong>
                    <span>· Lot {ev.lot_id}</span>
                    {ev.transaction_id && <span>· Tx {ev.transaction_id}</span>}
                    {ev.quantity_kg != null && <span>· {ev.quantity_kg} kg</span>}
                    {ev.evidence_ref && (
                      <span
                        className="px-2 py-0.5 rounded-full text-[10px]"
                        style={{ background: 'var(--accent-mint)', color: 'var(--text-emerald)' }}
                      >
                        Ref: {ev.evidence_ref}
                      </span>
                    )}
                  </div>
                  <div>{ev.summary}</div>
                  <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                    Actor: {ev.actor_name} ({ev.actor_role})
                  </div>
                </div>
                <span className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                  {new Date(ev.created_at).toLocaleString()}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </main>
  );
}
