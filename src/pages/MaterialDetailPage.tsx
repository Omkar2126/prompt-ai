import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api, resolveMediaUrl } from '../api/client';
import StatusBadge from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';
import type { CustodyEvent, DetailRequest, ScrapLot } from '../types';

export default function MaterialDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  const navigate = useNavigate();

  const [lot, setLot] = useState<ScrapLot | null>(null);
  const [events, setEvents] = useState<CustodyEvent[]>([]);
  const [detailReqs, setDetailReqs] = useState<DetailRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Buyer Offer state
  const [reqQty, setReqQty] = useState('');
  const [priceBasis, setPriceBasis] = useState('INR 185/kg ex-works');
  const [terms, setTerms] = useState('Pickup within 48 hours; digital weighbridge slip required');
  const [criteria, setCriteria] = useState('Dry sorted material matching QA grade');

  // Detail Request state
  const [detailMsg, setDetailMsg] = useState('');
  const [replyText, setReplyText] = useState<Record<string, string>>({});

  const load = async () => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const res = await api.getLotDetail(id);
      setLot(res.lot);
      setEvents(res.events);
      setDetailReqs(res.detail_requests);
      setReqQty(String(res.lot.quantity_kg));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load material details');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [id]);

  const handleSubmitOffer = async (e: FormEvent) => {
    e.preventDefault();
    if (!lot) return;
    setError(null);
    setNotice(null);
    try {
      await api.createOffer({
        lot_id: lot.id,
        requested_quantity_kg: Number(reqQty),
        proposed_price_basis: priceBasis,
        terms,
        acceptance_criteria: criteria,
      });
      setNotice('Offer submitted to Generator and recorded on custody timeline.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit offer');
    }
  };

  const handleRequestDetails = async (e: FormEvent) => {
    e.preventDefault();
    if (!lot || !detailMsg.trim()) return;
    try {
      await api.requestDetails(lot.id, detailMsg);
      setDetailMsg('');
      setNotice('Additional detail request sent to Generator.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to request details');
    }
  };

  const handleReplyDetail = async (reqId: string) => {
    const text = replyText[reqId];
    if (!text?.trim()) return;
    await api.respondDetailRequest(reqId, text);
    await load();
  };

  if (loading) {
    return (
      <main className="px-6 md:px-8 pb-10">
        <div className="surface-card p-6 text-xs" style={{ color: 'var(--text-secondary)' }}>
          Loading material details...
        </div>
      </main>
    );
  }

  if (!lot) {
    return (
      <main className="px-6 md:px-8 pb-10">
        <div className="surface-card p-6 text-xs text-red-400">{error || 'Material not found'}</div>
      </main>
    );
  }

  return (
    <main className="px-6 md:px-8 pb-10 space-y-5">
      {error && (
        <div className="surface-card p-3 text-xs text-red-400 border-red-500/30">{error}</div>
      )}
      {notice && (
        <div
          className="surface-card p-3 text-xs font-medium"
          style={{ background: 'var(--accent-mint)', color: '#16a34a' }}
        >
          {notice}
        </div>
      )}

      <div className="grid lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7 surface-card p-6 space-y-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="text-[11px] font-semibold text-emerald-400 uppercase tracking-wider">
                {lot.id} · {lot.category} / {lot.subtype}
              </div>
              <h2 className="text-lg font-semibold mt-0.5">{lot.title}</h2>
              <div className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                Generator: {lot.generator_company} · {lot.approx_location} ({lot.region})
              </div>
            </div>
            <StatusBadge status={lot.status} />
          </div>

          <div className="grid sm:grid-cols-3 gap-3 text-xs">
            <div className="subtle-box p-3">
              <div style={{ color: 'var(--text-secondary)' }}>Quantity</div>
              <div className="font-bold text-sm mt-0.5">{lot.quantity_kg} {lot.unit}</div>
            </div>
            <div className="subtle-box p-3">
              <div style={{ color: 'var(--text-secondary)' }}>Verified Grade</div>
              <div className="font-bold text-sm mt-0.5">
                {lot.verified_grade || 'Pending QA'} {lot.purity_percent ? `(${lot.purity_percent}%)` : ''}
              </div>
            </div>
            <div className="subtle-box p-3">
              <div style={{ color: 'var(--text-secondary)' }}>Availability</div>
              <div className="font-bold text-sm mt-0.5">{lot.availability_status}</div>
            </div>
          </div>

          <div className="subtle-box p-4 text-xs space-y-1.5">
            <div><strong>Source Process:</strong> {lot.source_process || 'Industrial manufacturing'}</div>
            <div><strong>Condition:</strong> {lot.condition_notes}</div>
            <div><strong>Handling Requirements:</strong> {lot.handling_requirements}</div>
            <div><strong>Description:</strong> {lot.description || 'No additional notes'}</div>
            {lot.tester_notes && (
              <div className="pt-1 text-emerald-400">
                <strong>Verifier Notes ({lot.tester_name}):</strong> {lot.tester_notes}
              </div>
            )}
          </div>

          {lot.images.length > 0 && (
            <div className="space-y-2">
              <div className="text-xs font-semibold">Uploaded Material Photographs</div>
              <div className="flex flex-wrap gap-2">
                {lot.images.map((url) => (
                  <img
                    key={url}
                    src={resolveMediaUrl(url)}
                    alt={lot.title}
                    className="w-28 h-28 object-cover rounded-xl border border-white/10"
                  />
                ))}
              </div>
            </div>
          )}

          {lot.ai_screening && (
            <div className="subtle-box p-4 text-xs space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold">
                  AI Advisory Screening ({lot.ai_screening.source})
                </span>
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-400">
                  Advisory Only · Not Certification
                </span>
              </div>
              <p style={{ color: 'var(--text-secondary)' }}>{lot.ai_screening.advisory_summary}</p>
              {lot.ai_screening.missing_specifications.length > 0 && (
                <div>
                  <strong>Missing Specs:</strong> {lot.ai_screening.missing_specifications.join(' · ')}
                </div>
              )}
              {lot.ai_screening.hazard_or_residue_flags.length > 0 && (
                <div className="text-amber-400">
                  <strong>Hazard / Residue Flags:</strong> {lot.ai_screening.hazard_or_residue_flags.join(' · ')}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="lg:col-span-5 space-y-4">
          {lot.status === 'verified' && user && (user.role === 'buyer' || user.role === 'admin') && (
            <div className="surface-card p-5 space-y-3">
              <h3 className="text-sm font-semibold">Submit Buyer Offer</h3>
              <form onSubmit={handleSubmitOffer} className="space-y-2.5 text-xs">
                <div>
                  <label className="block mb-1" style={{ color: 'var(--text-secondary)' }}>
                    Requested Quantity (kg, max {lot.quantity_kg})
                  </label>
                  <input
                    type="number"
                    min="1"
                    max={lot.quantity_kg}
                    step="any"
                    required
                    value={reqQty}
                    onChange={(e) => setReqQty(e.target.value)}
                    className="w-full subtle-box px-3 py-2 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block mb-1" style={{ color: 'var(--text-secondary)' }}>
                    Proposed Price Basis
                  </label>
                  <input
                    required
                    value={priceBasis}
                    onChange={(e) => setPriceBasis(e.target.value)}
                    className="w-full subtle-box px-3 py-2 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block mb-1" style={{ color: 'var(--text-secondary)' }}>
                    Commercial / Pickup Terms
                  </label>
                  <input
                    required
                    value={terms}
                    onChange={(e) => setTerms(e.target.value)}
                    className="w-full subtle-box px-3 py-2 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block mb-1" style={{ color: 'var(--text-secondary)' }}>
                    Acceptance Criteria
                  </label>
                  <input
                    required
                    value={criteria}
                    onChange={(e) => setCriteria(e.target.value)}
                    className="w-full subtle-box px-3 py-2 focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  className="w-full py-2.5 rounded-xl text-white font-semibold cursor-pointer"
                  style={{ background: 'var(--accent-green)' }}
                >
                  Submit Offer to Generator
                </button>
              </form>
            </div>
          )}

          {!user && (
            <div className="surface-card p-5 text-xs space-y-2">
              <div className="font-semibold">Sign in to Submit Offers or Request Specs</div>
              <button
                type="button"
                onClick={() => navigate('/login')}
                className="px-4 py-2 rounded-xl text-white font-semibold cursor-pointer"
                style={{ background: 'var(--accent-green)' }}
              >
                Sign In as Buyer
              </button>
            </div>
          )}

          <div className="surface-card p-5 space-y-3 text-xs">
            <h3 className="text-sm font-semibold">Additional Details Q&A</h3>
            {user && (user.role === 'buyer' || user.role === 'admin') && (
              <form onSubmit={handleRequestDetails} className="flex gap-2">
                <input
                  value={detailMsg}
                  onChange={(e) => setDetailMsg(e.target.value)}
                  placeholder="Ask generator about packaging, alloy cert..."
                  className="flex-1 subtle-box px-3 py-2 focus:outline-none"
                />
                <button
                  type="submit"
                  className="px-3 py-2 rounded-xl text-white font-semibold cursor-pointer"
                  style={{ background: 'var(--accent-green)' }}
                >
                  Ask
                </button>
              </form>
            )}
            {detailReqs.length === 0 ? (
              <div style={{ color: 'var(--text-secondary)' }}>No detail requests logged yet.</div>
            ) : (
              detailReqs.map((dr) => (
                <div key={dr.id} className="subtle-box p-3 space-y-1.5">
                  <div>
                    <strong>{dr.buyer_company}:</strong> {dr.message}
                  </div>
                  {dr.response ? (
                    <div className="text-emerald-400">
                      <strong>Generator Reply:</strong> {dr.response}
                    </div>
                  ) : user && (user.role === 'generator' || user.role === 'admin') ? (
                    <div className="flex gap-2 pt-1">
                      <input
                        value={replyText[dr.id] || ''}
                        onChange={(e) => setReplyText((p) => ({ ...p, [dr.id]: e.target.value }))}
                        placeholder="Reply to buyer..."
                        className="flex-1 subtle-box px-2 py-1 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => void handleReplyDetail(dr.id)}
                        className="px-2.5 py-1 rounded-lg text-white cursor-pointer"
                        style={{ background: 'var(--accent-green)' }}
                      >
                        Reply
                      </button>
                    </div>
                  ) : (
                    <div style={{ color: 'var(--text-secondary)' }}>Awaiting generator response</div>
                  )}
                </div>
              ))
            )}
          </div>

          <div className="surface-card p-5 space-y-2.5 text-xs">
            <h3 className="text-sm font-semibold">Lot Custody Events ({events.length})</h3>
            {events.map((ev) => (
              <div key={ev.id} className="subtle-box p-2.5">
                <div className="font-semibold">{ev.event_type}</div>
                <div style={{ color: 'var(--text-secondary)' }}>{ev.summary}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </main>
  );
}
