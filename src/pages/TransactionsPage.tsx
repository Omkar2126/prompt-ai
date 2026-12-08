import { Upload } from 'lucide-react';
import { useEffect, useState, type ChangeEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, resolveMediaUrl } from '../api/client';
import StatusBadge from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';
import type { Transaction } from '../types';

export default function TransactionsPage() {
  const { user } = useAuth();
  const navigate = useNavigate();

  const [txs, setTxs] = useState<Transaction[]>([]);
  const [receivedMap, setReceivedMap] = useState<Record<string, string>>({});
  const [acceptedMap, setAcceptedMap] = useState<Record<string, string>>({});
  const [discrepancyMap, setDiscrepancyMap] = useState<Record<string, string>>({});
  const [reuseSummaryMap, setReuseSummaryMap] = useState<Record<string, string>>({});
  const [reuseFilesMap, setReuseFilesMap] = useState<Record<string, string[]>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = async () => {
    if (!user) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await api.listTransactions();
      setTxs(res.transactions);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load transactions');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [user]);

  const handleConfirmReceipt = async (tx: Transaction) => {
    setError(null);
    setNotice(null);
    const expected = tx.actual_collected_kg ?? tx.agreed_quantity_kg;
    const received = Number(receivedMap[tx.id] ?? expected);
    const accepted = Number(acceptedMap[tx.id] ?? received);
    try {
      const res = await api.confirmReceipt(tx.id, {
        received_quantity_kg: received,
        accepted_quantity_kg: accepted,
        discrepancy_note: discrepancyMap[tx.id] || undefined,
      });
      setNotice(
        res.dispute_created
          ? 'Quantity discrepancy detected — formal dispute created without overwriting records.'
          : 'Receipt confirmed and recorded in chain of custody.'
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to confirm receipt');
    }
  };

  const handleUploadReuseFiles = async (txId: string, e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    const res = await api.uploadFiles(files);
    setReuseFilesMap((p) => ({ ...p, [txId]: [...(p[txId] || []), ...res.urls] }));
  };

  const handleSubmitReuse = async (txId: string) => {
    setError(null);
    setNotice(null);
    try {
      await api.submitReuseEvidence(txId, {
        reuse_summary:
          reuseSummaryMap[txId] || 'Processed in secondary smelting furnace; batch log attached.',
        reuse_evidence: reuseFilesMap[txId] || [],
      });
      setNotice('Reuse evidence submitted for authorized reviewer verification.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit reuse evidence');
    }
  };

  if (!user) {
    return (
      <main className="px-6 md:px-8 pb-10">
        <div className="surface-card p-6 text-xs space-y-3">
          <div>Sign in to track material transactions, confirm delivery receipts, and upload reuse evidence.</div>
          <button
            type="button"
            onClick={() => navigate('/login')}
            className="px-4 py-2 rounded-xl text-white font-semibold cursor-pointer"
            style={{ background: 'var(--accent-green)' }}
          >
            Sign In
          </button>
        </div>
      </main>
    );
  }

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

      {loading ? (
        <div className="surface-card p-6 text-xs" style={{ color: 'var(--text-secondary)' }}>
          Loading transactions...
        </div>
      ) : txs.length === 0 ? (
        <div className="surface-card p-6 text-xs" style={{ color: 'var(--text-secondary)' }}>
          No transactions created yet. Accept a buyer offer to initiate a transaction.
        </div>
      ) : (
        <div className="space-y-4">
          {txs.map((tx) => (
            <div key={tx.id} className="surface-card p-5 space-y-3 text-xs">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="text-[11px] font-semibold text-emerald-400">
                    {tx.id} · Lot {tx.lot_id} · Offer {tx.offer_id}
                  </div>
                  <h3 className="text-base font-semibold mt-0.5">{tx.lot_title || tx.lot_id}</h3>
                  <div style={{ color: 'var(--text-secondary)' }}>
                    {tx.generator_company} → {tx.collector_company || 'Unassigned Collector'} →{' '}
                    {tx.buyer_company}
                  </div>
                </div>
                <StatusBadge status={tx.status} />
              </div>

              <div className="grid sm:grid-cols-4 gap-2.5">
                <div className="subtle-box p-2.5">
                  <div style={{ color: 'var(--text-secondary)' }}>Agreed Qty</div>
                  <div className="font-bold">{tx.agreed_quantity_kg} kg</div>
                </div>
                <div className="subtle-box p-2.5">
                  <div style={{ color: 'var(--text-secondary)' }}>Collected Qty</div>
                  <div className="font-bold">
                    {tx.actual_collected_kg != null ? `${tx.actual_collected_kg} kg` : 'Pending pickup'}
                  </div>
                </div>
                <div className="subtle-box p-2.5">
                  <div style={{ color: 'var(--text-secondary)' }}>Received Qty</div>
                  <div className="font-bold">
                    {tx.received_quantity_kg != null ? `${tx.received_quantity_kg} kg` : 'Pending receipt'}
                  </div>
                </div>
                <div className="subtle-box p-2.5">
                  <div style={{ color: 'var(--text-secondary)' }}>Accepted Qty</div>
                  <div className="font-bold">
                    {tx.accepted_quantity_kg != null ? `${tx.accepted_quantity_kg} kg` : 'Pending'}
                  </div>
                </div>
              </div>

              {tx.pickup_notes && (
                <div className="subtle-box p-3">
                  <strong>Pickup Note:</strong> {tx.pickup_notes}
                </div>
              )}
              {tx.discrepancy_note && (
                <div className="subtle-box p-3 text-red-400">
                  <strong>Discrepancy / Dispute:</strong> {tx.discrepancy_note}
                </div>
              )}
              {tx.reuse_summary && (
                <div className="subtle-box p-3 text-emerald-400">
                  <strong>Reuse Evidence:</strong> {tx.reuse_summary}
                  {tx.reuse_reviewer_notes && (
                    <div className="mt-1">
                      <strong>Verifier Review:</strong> {tx.reuse_reviewer_notes}
                    </div>
                  )}
                </div>
              )}

              {(user.role === 'buyer' || user.role === 'admin') &&
                (tx.status === 'delivered' || tx.status === 'picked_up') && (
                  <div className="subtle-box p-4 space-y-2.5">
                    <div className="font-semibold">Confirm Buyer Receipt (Discrepancies Auto-Raise Dispute)</div>
                    <div className="grid sm:grid-cols-3 gap-2">
                      <input
                        type="number"
                        step="any"
                        value={receivedMap[tx.id] ?? String(tx.actual_collected_kg ?? tx.agreed_quantity_kg)}
                        onChange={(e) => setReceivedMap((p) => ({ ...p, [tx.id]: e.target.value }))}
                        placeholder="Received kg"
                        className="subtle-box px-3 py-1.5 focus:outline-none"
                      />
                      <input
                        type="number"
                        step="any"
                        value={acceptedMap[tx.id] ?? String(tx.actual_collected_kg ?? tx.agreed_quantity_kg)}
                        onChange={(e) => setAcceptedMap((p) => ({ ...p, [tx.id]: e.target.value }))}
                        placeholder="Accepted kg"
                        className="subtle-box px-3 py-1.5 focus:outline-none"
                      />
                      <input
                        value={discrepancyMap[tx.id] ?? ''}
                        onChange={(e) => setDiscrepancyMap((p) => ({ ...p, [tx.id]: e.target.value }))}
                        placeholder="Discrepancy note (if any)"
                        className="subtle-box px-3 py-1.5 focus:outline-none"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleConfirmReceipt(tx)}
                      className="px-4 py-2 rounded-xl text-white font-semibold cursor-pointer"
                      style={{ background: 'var(--accent-green)' }}
                    >
                      Confirm Receipt & Weighment
                    </button>
                  </div>
                )}

              {(user.role === 'buyer' || user.role === 'admin') && tx.status === 'receipt_confirmed' && (
                <div className="subtle-box p-4 space-y-2.5">
                  <div className="font-semibold">Submit Reuse Evidence</div>
                  <input
                    value={reuseSummaryMap[tx.id] ?? ''}
                    onChange={(e) => setReuseSummaryMap((p) => ({ ...p, [tx.id]: e.target.value }))}
                    placeholder="e.g., Charged into induction furnace Batch #DF-502 for industrial casting"
                    className="w-full subtle-box px-3 py-2 focus:outline-none"
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="px-3 py-1.5 rounded-lg subtle-box inline-flex items-center gap-1.5 cursor-pointer">
                      <Upload className="w-3.5 h-3.5" />
                      Upload Evidence Photo/Doc
                      <input
                        type="file"
                        multiple
                        accept="image/*,.pdf"
                        onChange={(e) => void handleUploadReuseFiles(tx.id, e)}
                        className="hidden"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => void handleSubmitReuse(tx.id)}
                      className="px-4 py-1.5 rounded-lg text-white font-semibold cursor-pointer"
                      style={{ background: 'var(--accent-green)' }}
                    >
                      Submit Reuse Evidence
                    </button>
                  </div>
                  {(reuseFilesMap[tx.id] || []).length > 0 && (
                    <div className="flex gap-2">
                      {reuseFilesMap[tx.id].map((u) => (
                        <img
                          key={u}
                          src={resolveMediaUrl(u)}
                          alt="Reuse evidence"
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
