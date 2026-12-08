import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import StatusBadge from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';
import type { Dispute, Organization, Transaction, User } from '../types';

export default function AdminPage() {
  const { user } = useAuth();
  const navigate = useNavigate();

  const [users, setUsers] = useState<User[]>([]);
  const [orgs, setOrgs] = useState<Organization[]>([]);
  const [disputes, setDisputes] = useState<Dispute[]>([]);
  const [txs, setTxs] = useState<Transaction[]>([]);
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});
  const [resolutionNotes, setResolutionNotes] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    if (!user || user.role !== 'admin') return;
    try {
      const [overview, txRes] = await Promise.all([api.getAdminOverview(), api.listTransactions()]);
      setUsers(overview.users);
      setOrgs(overview.organizations);
      setDisputes(overview.disputes);
      setTxs(txRes.transactions);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load admin overview');
    }
  };

  useEffect(() => {
    void load();
  }, [user]);

  if (!user || user.role !== 'admin') {
    return (
      <main className="px-6 md:px-8 pb-10">
        <div className="surface-card p-6 text-xs space-y-3">
          <h2 className="text-base font-semibold">Admin / Authorized Verifier Access Required</h2>
          <p style={{ color: 'var(--text-secondary)' }}>
            Sign in with the Admin / QA Verifier account to verify reuse evidence, resolve quantity disputes, and inspect organizations.
          </p>
          <button
            type="button"
            onClick={() => navigate('/login')}
            className="px-4 py-2 rounded-xl text-white font-semibold cursor-pointer"
            style={{ background: 'var(--accent-green)' }}
          >
            Sign In as Admin
          </button>
        </div>
      </main>
    );
  }

  const handleVerifyReuse = async (txId: string, approve: boolean) => {
    await api.verifyReuseEvidence(txId, {
      approve,
      reviewer_notes:
        reviewNotes[txId] || (approve ? 'Reuse batch log & evidence verified.' : 'Additional evidence requested.'),
    });
    await load();
  };

  const handleResolveDispute = async (disputeId: string) => {
    await api.resolveDispute(
      disputeId,
      resolutionNotes[disputeId] || 'Reconciled weighbridge ticket and confirmed accepted net weight.'
    );
    await load();
  };

  const pendingReuseTxs = txs.filter((t) => t.status === 'reuse_submitted');
  const openDisputes = disputes.filter((d) => d.status === 'open');

  return (
    <main className="px-6 md:px-8 pb-10 space-y-5">
      {error && <div className="surface-card p-3 text-xs text-red-400">{error}</div>}

      <div className="grid lg:grid-cols-2 gap-4">
        <div className="surface-card p-5 space-y-3 text-xs">
          <h2 className="text-sm font-semibold">Reuse Evidence Verification Queue ({pendingReuseTxs.length})</h2>
          {pendingReuseTxs.length === 0 ? (
            <div className="subtle-box p-4" style={{ color: 'var(--text-secondary)' }}>
              No reuse evidence submissions awaiting review.
            </div>
          ) : (
            pendingReuseTxs.map((tx) => (
              <div key={tx.id} className="subtle-box p-4 space-y-2">
                <div className="flex justify-between">
                  <strong>{tx.id} — {tx.lot_title || tx.lot_id}</strong>
                  <StatusBadge status={tx.status} />
                </div>
                <div><strong>Buyer:</strong> {tx.buyer_company} ({tx.accepted_quantity_kg} kg)</div>
                <div><strong>Summary:</strong> {tx.reuse_summary}</div>
                <input
                  value={reviewNotes[tx.id] ?? ''}
                  onChange={(e) => setReviewNotes((p) => ({ ...p, [tx.id]: e.target.value }))}
                  placeholder="Verifier review notes..."
                  className="w-full subtle-box px-3 py-1.5 focus:outline-none"
                />
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => void handleVerifyReuse(tx.id, true)}
                    className="px-3.5 py-1.5 rounded-lg text-white font-semibold cursor-pointer"
                    style={{ background: 'var(--accent-green)' }}
                  >
                    Approve Verified Reuse
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleVerifyReuse(tx.id, false)}
                    className="px-3 py-1.5 rounded-lg bg-red-500/20 text-red-400 font-medium cursor-pointer"
                  >
                    Return Evidence
                  </button>
                </div>
              </div>
            ))
          )}
        </div>

        <div className="surface-card p-5 space-y-3 text-xs">
          <h2 className="text-sm font-semibold">Quantity Discrepancy Disputes ({openDisputes.length} open)</h2>
          {disputes.length === 0 ? (
            <div className="subtle-box p-4" style={{ color: 'var(--text-secondary)' }}>
              No quantity discrepancy disputes recorded.
            </div>
          ) : (
            disputes.map((d) => (
              <div key={d.id} className="subtle-box p-4 space-y-2">
                <div className="flex justify-between">
                  <strong>{d.id} · Tx {d.transaction_id}</strong>
                  <StatusBadge status={d.status} />
                </div>
                <div>Expected: {d.expected_kg} kg · Actual: {d.actual_kg} kg</div>
                <div style={{ color: 'var(--text-secondary)' }}>{d.reason}</div>
                {d.status === 'open' && (
                  <div className="flex gap-2 pt-1">
                    <input
                      value={resolutionNotes[d.id] ?? ''}
                      onChange={(e) => setResolutionNotes((p) => ({ ...p, [d.id]: e.target.value }))}
                      placeholder="Resolution note..."
                      className="flex-1 subtle-box px-3 py-1.5 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => void handleResolveDispute(d.id)}
                      className="px-3.5 py-1.5 rounded-lg text-white font-semibold cursor-pointer"
                      style={{ background: 'var(--accent-green)' }}
                    >
                      Resolve
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </div>

      <div className="grid lg:grid-cols-2 gap-4">
        <div className="surface-card p-5 space-y-2.5 text-xs">
          <h3 className="text-sm font-semibold">Registered Organizations ({orgs.length})</h3>
          {orgs.map((o) => (
            <div key={o.id} className="subtle-box p-3 flex justify-between gap-2">
              <div>
                <div className="font-semibold">{o.name}</div>
                <div style={{ color: 'var(--text-secondary)' }}>
                  {o.industry_sector} · {o.cluster_location}, {o.region}
                </div>
              </div>
              <span className="capitalize font-medium text-emerald-400">{o.role_type}</span>
            </div>
          ))}
        </div>

        <div className="surface-card p-5 space-y-2.5 text-xs">
          <h3 className="text-sm font-semibold">Ecosystem Users ({users.length})</h3>
          {users.map((u) => (
            <div key={u.id} className="subtle-box p-3 flex justify-between gap-2">
              <div>
                <div className="font-semibold">{u.full_name}</div>
                <div style={{ color: 'var(--text-secondary)' }}>{u.email}</div>
              </div>
              <span className="capitalize font-medium text-emerald-400">{u.role}</span>
            </div>
          ))}
        </div>
      </div>
    </main>
  );
}
