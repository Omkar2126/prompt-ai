import { Upload } from 'lucide-react';
import { useEffect, useState, type ChangeEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, resolveMediaUrl } from '../api/client';
import StatusBadge from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';
import type { Transaction } from '../types';

export default function CollectorTasksPage() {
  const { user } = useAuth();
  const navigate = useNavigate();

  const [txs, setTxs] = useState<Transaction[]>([]);
  const [weightMap, setWeightMap] = useState<Record<string, string>>({});
  const [notesMap, setNotesMap] = useState<Record<string, string>>({});
  const [evidenceMap, setEvidenceMap] = useState<Record<string, string[]>>({});
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = async () => {
    if (!user) return;
    try {
      const res = await api.listTransactions();
      setTxs(res.transactions);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load collector tasks');
    }
  };

  useEffect(() => {
    void load();
  }, [user]);

  if (!user || (user.role !== 'collector' && user.role !== 'admin')) {
    return (
      <main className="px-6 md:px-8 pb-10">
        <div className="surface-card p-6 text-xs space-y-3">
          <div>Sign in as a Collector / Recovery Partner to accept pickup tasks and record weighment & handover.</div>
          <button
            type="button"
            onClick={() => navigate('/login')}
            className="px-4 py-2 rounded-xl text-white font-semibold cursor-pointer"
            style={{ background: 'var(--accent-green)' }}
          >
            Sign In as Collector
          </button>
        </div>
      </main>
    );
  }

  const handleAcceptTask = async (txId: string) => {
    setError(null);
    await api.acceptCollectorTask(txId);
    setNotice(`Accepted task ${txId}. Ready for pickup weighment.`);
    await load();
  };

  const handleEvidenceUpload = async (txId: string, e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    const res = await api.uploadFiles(files);
    setEvidenceMap((p) => ({ ...p, [txId]: [...(p[txId] || []), ...res.urls] }));
  };

  const handleRecordPickup = async (tx: Transaction, confirmHandover: boolean) => {
    setError(null);
    setNotice(null);
    try {
      await api.recordPickup(tx.id, {
        actual_collected_kg: Number(weightMap[tx.id] ?? tx.agreed_quantity_kg),
        pickup_notes: notesMap[tx.id] || 'Weighbridge verified at generator gate and dispatched.',
        pickup_evidence: evidenceMap[tx.id] || [],
        confirm_handover: confirmHandover,
      });
      setNotice(
        confirmHandover
          ? 'Pickup weight recorded and handover confirmed to buyer.'
          : 'Pickup weight & evidence saved.'
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to record pickup');
    }
  };

  return (
    <main className="px-6 md:px-8 pb-10 space-y-4">
      {error && <div className="surface-card p-3 text-xs text-red-400">{error}</div>}
      {notice && (
        <div
          className="surface-card p-3 text-xs font-medium"
          style={{ background: 'var(--accent-mint)', color: '#16a34a' }}
        >
          {notice}
        </div>
      )}

      {txs.length === 0 ? (
        <div className="surface-card p-6 text-xs" style={{ color: 'var(--text-secondary)' }}>
          No collection tasks assigned yet. Tasks appear here as soon as a Generator accepts a Buyer offer.
        </div>
      ) : (
        <div className="grid md:grid-cols-2 gap-4">
          {txs.map((tx) => (
            <div key={tx.id} className="surface-card p-5 space-y-3 text-xs">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-[11px] font-semibold text-emerald-400">
                    {tx.id} · Lot {tx.lot_id}
                  </div>
                  <h3 className="text-sm font-semibold mt-0.5">{tx.lot_title || tx.lot_id}</h3>
                  <div style={{ color: 'var(--text-secondary)' }}>
                    Pickup: {tx.generator_company} → Deliver: {tx.buyer_company}
                  </div>
                </div>
                <StatusBadge status={tx.status} />
              </div>

              <div className="subtle-box p-3 space-y-1">
                <div><strong>Expected Weight:</strong> {tx.agreed_quantity_kg} kg</div>
                {tx.actual_collected_kg != null && (
                  <div><strong>Actual Recorded Weight:</strong> {tx.actual_collected_kg} kg</div>
                )}
              </div>

              {(tx.status === 'offer_accepted' || tx.status === 'collector_assigned') && (
                <div className="space-y-2.5">
                  <button
                    type="button"
                    onClick={() => void handleAcceptTask(tx.id)}
                    className="px-3.5 py-1.5 rounded-lg subtle-box font-medium cursor-pointer"
                  >
                    Accept / Coordinate Pickup
                  </button>

                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="number"
                      step="any"
                      value={weightMap[tx.id] ?? String(tx.agreed_quantity_kg)}
                      onChange={(e) => setWeightMap((p) => ({ ...p, [tx.id]: e.target.value }))}
                      placeholder="Actual weight (kg)"
                      className="subtle-box px-3 py-1.5 focus:outline-none"
                    />
                    <input
                      value={notesMap[tx.id] ?? 'Gate weighbridge slip verified'}
                      onChange={(e) => setNotesMap((p) => ({ ...p, [tx.id]: e.target.value }))}
                      placeholder="Pickup / slip notes"
                      className="subtle-box px-3 py-1.5 focus:outline-none"
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <label className="px-3 py-1.5 rounded-lg subtle-box inline-flex items-center gap-1.5 cursor-pointer">
                      <Upload className="w-3.5 h-3.5" />
                      Upload Pickup Evidence
                      <input
                        type="file"
                        multiple
                        accept="image/*,.pdf"
                        onChange={(e) => void handleEvidenceUpload(tx.id, e)}
                        className="hidden"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => void handleRecordPickup(tx, true)}
                      className="px-4 py-1.5 rounded-lg text-white font-semibold cursor-pointer"
                      style={{ background: 'var(--accent-green)' }}
                    >
                      Record Weight & Confirm Handover
                    </button>
                  </div>

                  {(evidenceMap[tx.id] || []).length > 0 && (
                    <div className="flex gap-2">
                      {evidenceMap[tx.id].map((u) => (
                        <img
                          key={u}
                          src={resolveMediaUrl(u)}
                          alt="Pickup evidence"
                          className="w-14 h-14 object-cover rounded-lg"
                        />
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </main>
  );
}
