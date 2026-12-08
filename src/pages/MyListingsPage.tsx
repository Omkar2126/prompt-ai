import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import StatusBadge from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';
import type { ScrapLot } from '../types';

export default function MyListingsPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [lots, setLots] = useState<ScrapLot[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadLots = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.listMyLots();
      setLots(res.lots);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load listings');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (user && (user.role === 'generator' || user.role === 'admin')) {
      void loadLots();
    } else {
      setLoading(false);
    }
  }, [user]);

  if (!user || (user.role !== 'generator' && user.role !== 'admin')) {
    return (
      <main className="px-6 md:px-8 pb-10">
        <div className="surface-card p-6 text-xs space-y-3">
          <div>Sign in as a Generator to view and manage your material drafts and submissions.</div>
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

  const handleSubmitDraft = async (lotId: string) => {
    await api.submitLot(lotId);
    await api.runAiScreen(lotId);
    await loadLots();
  };

  return (
    <main className="px-6 md:px-8 pb-10 space-y-4">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
          Showing {lots.length} industrial by-product listings owned by {user.org_name || user.full_name}
        </div>
        <button
          type="button"
          onClick={() => navigate('/listings/new')}
          className="px-4 py-2 rounded-xl text-xs font-semibold text-white cursor-pointer"
          style={{ background: 'var(--accent-green)' }}
        >
          + New Waste Listing
        </button>
      </div>

      {error && (
        <div className="surface-card p-4 text-xs text-red-400">{error}</div>
      )}

      {loading ? (
        <div className="surface-card p-6 text-xs" style={{ color: 'var(--text-secondary)' }}>
          Loading listings...
        </div>
      ) : lots.length === 0 ? (
        <div className="surface-card p-6 text-xs" style={{ color: 'var(--text-secondary)' }}>
          No listings yet. Create your first structured material listing to begin.
        </div>
      ) : (
        <div className="grid md:grid-cols-2 gap-4">
          {lots.map((lot, idx) => (
            <div key={lot.id} className={`surface-card p-5 animate-enter delay-${(idx % 4) + 1} space-y-3`}>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                    {lot.id} · {lot.category} / {lot.subtype || 'General'}
                  </div>
                  <h3 className="text-sm font-semibold mt-0.5">{lot.title}</h3>
                </div>
                <StatusBadge status={lot.status} />
              </div>

              <div className="subtle-box p-3 text-xs space-y-1">
                <div>
                  Quantity: <strong>{lot.quantity_kg} {lot.unit}</strong> · Region: {lot.region}
                </div>
                <div style={{ color: 'var(--text-secondary)' }}>{lot.condition_notes}</div>
              </div>

              <div className="flex flex-wrap gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => navigate(`/materials/${lot.id}`)}
                  className="px-3 py-1.5 rounded-lg subtle-box font-medium cursor-pointer"
                >
                  View Details
                </button>
                {(lot.status === 'draft' || lot.status === 'pending_verification' || lot.status === 'rejected') && (
                  <button
                    type="button"
                    onClick={() => navigate(`/listings/new?edit=${lot.id}`)}
                    className="px-3 py-1.5 rounded-lg subtle-box font-medium cursor-pointer"
                  >
                    Edit
                  </button>
                )}
                {(lot.status === 'draft' || lot.status === 'rejected') && (
                  <button
                    type="button"
                    onClick={() => void handleSubmitDraft(lot.id)}
                    className="px-3 py-1.5 rounded-lg text-white font-semibold cursor-pointer"
                    style={{ background: 'var(--accent-green)' }}
                  >
                    Submit for Verification
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </main>
  );
}
