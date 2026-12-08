import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import type { BuyerRequirement, MatchResult } from '../types';

export default function MatchingResultsPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const reqIdParam = searchParams.get('req');

  const [reqs, setReqs] = useState<BuyerRequirement[]>([]);
  const [selectedReqId, setSelectedReqId] = useState(reqIdParam || '');
  const [matches, setMatches] = useState<MatchResult[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!user) return;
    api.listRequirements().then((res) => {
      setReqs(res.requirements);
      if (!selectedReqId && res.requirements.length > 0) {
        setSelectedReqId(res.requirements[0].id);
      }
    });
  }, [user]);

  useEffect(() => {
    if (!selectedReqId || !user) return;
    setLoading(true);
    api
      .evaluateMatching(selectedReqId)
      .then((res) => setMatches(res.matches))
      .finally(() => setLoading(false));
  }, [selectedReqId, user]);

  if (!user) {
    return (
      <main className="px-6 md:px-8 pb-10">
        <div className="surface-card p-6 text-xs space-y-3">
          <div>Sign in to run explainable compatibility matching against verified industrial lots.</div>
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
    <main className="px-6 md:px-8 pb-10 space-y-5">
      <div className="surface-card p-4 animate-enter flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-3 flex-wrap">
          <span className="font-semibold">Requirement Profile:</span>
          <select
            value={selectedReqId}
            onChange={(e) => setSelectedReqId(e.target.value)}
            className="subtle-box px-3 py-1.5 focus:outline-none"
          >
            {reqs.map((r) => (
              <option key={r.id} value={r.id}>
                {r.id} — {r.material_category} ({r.subtype}) · {r.min_quantity_kg}-{r.max_quantity_kg} kg
              </option>
            ))}
          </select>
        </div>
        <button
          type="button"
          onClick={() => navigate('/requirements')}
          className="px-3 py-1.5 rounded-lg subtle-box font-medium cursor-pointer"
        >
          + New Requirement
        </button>
      </div>

      {loading ? (
        <div className="surface-card p-6 text-xs" style={{ color: 'var(--text-secondary)' }}>
          Calculating deterministic weighted compatibility scores...
        </div>
      ) : (
        <div className="grid md:grid-cols-2 gap-4">
          {matches.map((m, idx) => (
            <div key={m.lot.id} className={`surface-card p-5 animate-enter delay-${(idx % 4) + 1} space-y-3`}>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="text-[11px] uppercase tracking-wider text-emerald-400 font-semibold">
                    {m.lot.id} · {m.lot.category} / {m.lot.subtype}
                  </span>
                  <h3 className="text-base font-semibold mt-0.5">{m.lot.title}</h3>
                </div>
                <span
                  className="px-2.5 py-1 rounded-lg text-xs font-bold shrink-0"
                  style={{
                    background: m.excluded ? 'rgba(239, 68, 68, 0.16)' : 'var(--accent-mint)',
                    color: m.excluded ? '#ef4444' : '#16a34a',
                  }}
                >
                  {m.excluded ? 'Excluded' : `${m.score}% Match`}
                </span>
              </div>

              {m.excluded ? (
                <div className="subtle-box p-3 text-xs text-red-400">{m.exclusion_reason}</div>
              ) : (
                <>
                  <div className="grid grid-cols-5 gap-1.5 text-[10px] text-center">
                    <div className="subtle-box p-1.5">
                      <div style={{ color: 'var(--text-secondary)' }}>Cat 35%</div>
                      <div className="font-bold">{m.breakdown.category_fit}</div>
                    </div>
                    <div className="subtle-box p-1.5">
                      <div style={{ color: 'var(--text-secondary)' }}>Spec 25%</div>
                      <div className="font-bold">{m.breakdown.specification_fit}</div>
                    </div>
                    <div className="subtle-box p-1.5">
                      <div style={{ color: 'var(--text-secondary)' }}>Qty 15%</div>
                      <div className="font-bold">{m.breakdown.quantity_fit}</div>
                    </div>
                    <div className="subtle-box p-1.5">
                      <div style={{ color: 'var(--text-secondary)' }}>Dist 15%</div>
                      <div className="font-bold">{m.breakdown.distance_band}</div>
                    </div>
                    <div className="subtle-box p-1.5">
                      <div style={{ color: 'var(--text-secondary)' }}>Avail 10%</div>
                      <div className="font-bold">{m.breakdown.availability}</div>
                    </div>
                  </div>

                  <div className="subtle-box p-3 text-xs space-y-1">
                    <div><strong>Quantity Fit:</strong> {m.quantity_suitability}</div>
                    <div><strong>Specs:</strong> {m.spec_compatibility}</div>
                    <div><strong>Availability:</strong> {m.availability_note}</div>
                    {m.compatibility_reasons.length > 0 && (
                      <div style={{ color: 'var(--text-secondary)' }}>
                        <strong>Reasons:</strong> {m.compatibility_reasons.join(' ')}
                      </div>
                    )}
                    {m.missing_information.length > 0 && (
                      <div className="text-amber-400">
                        <strong>Missing Info:</strong> {m.missing_information.join(' · ')}
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => navigate(`/materials/${m.lot.id}`)}
                    className="w-full py-2.5 rounded-xl text-xs font-semibold text-white cursor-pointer"
                    style={{ background: 'var(--accent-green)' }}
                  >
                    Inspect Lot & Submit Offer →
                  </button>
                </>
              )}
            </div>
          ))}
        </div>
      )}
    </main>
  );
}
