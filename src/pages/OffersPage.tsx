import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import StatusBadge from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';
import type { Offer } from '../types';

export default function OffersPage() {
  const { user } = useAuth();
  const navigate = useNavigate();

  const [offers, setOffers] = useState<Offer[]>([]);
  const [noteMap, setNoteMap] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadOffers = async () => {
    if (!user) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await api.listOffers();
      setOffers(res.offers);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load offers');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadOffers();
  }, [user]);

  const handleRespond = async (offerId: string, action: 'accept' | 'reject' | 'request_changes') => {
    setError(null);
    try {
      await api.respondOffer(
        offerId,
        action,
        noteMap[offerId] || (action === 'accept' ? 'Accepted; collector pickup queued.' : 'Updated by generator.')
      );
      await loadOffers();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed');
    }
  };

  if (!user) {
    return (
      <main className="px-6 md:px-8 pb-10">
        <div className="surface-card p-6 text-xs space-y-3">
          <div>Sign in as a Buyer or Generator to view and respond to offers.</div>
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

      {loading ? (
        <div className="surface-card p-6 text-xs" style={{ color: 'var(--text-secondary)' }}>
          Loading offers...
        </div>
      ) : offers.length === 0 ? (
        <div className="surface-card p-6 text-xs space-y-2">
          <div>No offers yet for your account.</div>
          <button
            type="button"
            onClick={() => navigate('/marketplace')}
            className="px-4 py-2 rounded-xl text-white font-semibold cursor-pointer"
            style={{ background: 'var(--accent-green)' }}
          >
            Browse Marketplace
          </button>
        </div>
      ) : (
        <div className="grid md:grid-cols-2 gap-4">
          {offers.map((offer, idx) => (
            <div key={offer.id} className={`surface-card p-5 animate-enter delay-${(idx % 4) + 1} space-y-3 text-xs`}>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-[11px] font-semibold text-emerald-400">
                    {offer.id} · Lot {offer.lot_id}
                  </div>
                  <h3 className="text-sm font-semibold mt-0.5">{offer.lot_title || offer.lot_id}</h3>
                  <div style={{ color: 'var(--text-secondary)' }}>Buyer: {offer.buyer_company}</div>
                </div>
                <StatusBadge status={offer.status} />
              </div>

              <div className="subtle-box p-3 space-y-1">
                <div><strong>Quantity:</strong> {offer.requested_quantity_kg} kg</div>
                <div><strong>Price Basis:</strong> {offer.proposed_price_basis}</div>
                <div><strong>Terms:</strong> {offer.terms}</div>
                <div><strong>Acceptance Criteria:</strong> {offer.acceptance_criteria}</div>
                {offer.generator_response_note && (
                  <div className="text-emerald-400 pt-1">
                    <strong>Generator Note:</strong> {offer.generator_response_note}
                  </div>
                )}
              </div>

              {(user.role === 'generator' || user.role === 'admin') &&
                (offer.status === 'pending' || offer.status === 'changes_requested') && (
                  <div className="space-y-2">
                    <input
                      value={noteMap[offer.id] || ''}
                      onChange={(e) => setNoteMap((p) => ({ ...p, [offer.id]: e.target.value }))}
                      placeholder="Optional response note..."
                      className="w-full subtle-box px-3 py-1.5 focus:outline-none"
                    />
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => void handleRespond(offer.id, 'accept')}
                        className="px-3.5 py-1.5 rounded-lg text-white font-semibold cursor-pointer"
                        style={{ background: 'var(--accent-green)' }}
                      >
                        Accept Offer
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleRespond(offer.id, 'request_changes')}
                        className="px-3 py-1.5 rounded-lg subtle-box font-medium cursor-pointer"
                      >
                        Request Changes
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleRespond(offer.id, 'reject')}
                        className="px-3 py-1.5 rounded-lg bg-red-500/20 text-red-400 font-medium cursor-pointer"
                      >
                        Reject
                      </button>
                    </div>
                  </div>
                )}
            </div>
          ))}
        </div>
      )}
    </main>
  );
}
