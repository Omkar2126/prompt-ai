import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import AuthRequiredCard from '../components/AuthRequiredCard';
import FeedbackBanner from '../components/FeedbackBanner';
import { useAuth } from '../context/AuthContext';
import type { BuyerRequirement } from '../types';

export default function RequirementsPage() {
  const { user } = useAuth();
  const navigate = useNavigate();

  const [reqs, setReqs] = useState<BuyerRequirement[]>([]);
  const [category, setCategory] = useState('Metal');
  const [subtype, setSubtype] = useState('Aluminium 6061');
  const [specs, setSpecs] = useState('Grade A Al-6061 CNC dry offcuts minimum 95% purity');
  const [minQty, setMinQty] = useState('100');
  const [maxQty, setMaxQty] = useState('600');
  const [region, setRegion] = useState('Pune');
  const [distanceBand, setDistanceBand] = useState('regional');
  const [availability, setAvailability] = useState('Immediate');
  const [excludeHazards, setExcludeHazards] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadReqs = async () => {
    if (!user) return;
    try {
      const res = await api.listRequirements();
      setReqs(res.requirements);
    } catch {
      // Handled cleanly
    }
  };

  useEffect(() => {
    void loadReqs();
  }, [user]);

  if (!user) {
    return (
      <AuthRequiredCard
        title="Buyer Sign-In Required"
        message="Sign in as a Manufacturer / Buyer to submit material requirements and run the matching engine."
        ctaLabel="Sign In as Buyer"
      />
    );
  }

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const res = await api.createRequirement({
        material_category: category,
        subtype,
        required_specs: specs,
        min_quantity_kg: Number(minQty),
        max_quantity_kg: Number(maxQty),
        preferred_region: region,
        max_distance_band: distanceBand,
        required_availability: availability,
        exclude_hazards: excludeHazards,
      });
      await loadReqs();
      navigate(`/matching?req=${res.requirement.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save requirement');
    }
  };

  return (
    <main className="px-6 md:px-8 pb-10 grid lg:grid-cols-12 gap-5">
      <div className="lg:col-span-6 surface-card p-6 animate-enter delay-1 space-y-4">
        <h2 className="text-base font-semibold">Submit Buyer Material Requirement</h2>
        <FeedbackBanner error={error} />

        <form onSubmit={handleCreate} className="space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="req-category" className="block mb-1" style={{ color: 'var(--text-secondary)' }}>
                Category
              </label>
              <select
                id="req-category"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full subtle-box px-3 py-2"
              >
                <option value="Metal">Metal</option>
                <option value="Plastic">Plastic</option>
                <option value="Packaging">Packaging</option>
                <option value="Textile">Textile</option>
              </select>
            </div>
            <div>
              <label htmlFor="req-subtype" className="block mb-1" style={{ color: 'var(--text-secondary)' }}>
                Target Subtype / Alloy
              </label>
              <input
                id="req-subtype"
                value={subtype}
                onChange={(e) => setSubtype(e.target.value)}
                className="w-full subtle-box px-3 py-2"
              />
            </div>
          </div>

          <div>
            <label htmlFor="req-specs" className="block mb-1" style={{ color: 'var(--text-secondary)' }}>
              Required Specifications
            </label>
            <input
              id="req-specs"
              value={specs}
              onChange={(e) => setSpecs(e.target.value)}
              className="w-full subtle-box px-3 py-2"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="req-min-qty" className="block mb-1" style={{ color: 'var(--text-secondary)' }}>
                Min Quantity (kg)
              </label>
              <input
                id="req-min-qty"
                type="number"
                value={minQty}
                onChange={(e) => setMinQty(e.target.value)}
                className="w-full subtle-box px-3 py-2"
              />
            </div>
            <div>
              <label htmlFor="req-max-qty" className="block mb-1" style={{ color: 'var(--text-secondary)' }}>
                Max Quantity (kg)
              </label>
              <input
                id="req-max-qty"
                type="number"
                value={maxQty}
                onChange={(e) => setMaxQty(e.target.value)}
                className="w-full subtle-box px-3 py-2"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label htmlFor="req-region" className="block mb-1" style={{ color: 'var(--text-secondary)' }}>
                Preferred Region
              </label>
              <input
                id="req-region"
                value={region}
                onChange={(e) => setRegion(e.target.value)}
                className="w-full subtle-box px-3 py-2"
              />
            </div>
            <div>
              <label htmlFor="req-distance" className="block mb-1" style={{ color: 'var(--text-secondary)' }}>
                Distance Band
              </label>
              <select
                id="req-distance"
                value={distanceBand}
                onChange={(e) => setDistanceBand(e.target.value)}
                className="w-full subtle-box px-3 py-2"
              >
                <option value="same_cluster">Same Cluster</option>
                <option value="regional">Regional</option>
                <option value="inter_city">Inter-City</option>
                <option value="national">National</option>
              </select>
            </div>
            <div>
              <label htmlFor="req-avail" className="block mb-1" style={{ color: 'var(--text-secondary)' }}>
                Availability
              </label>
              <select
                id="req-avail"
                value={availability}
                onChange={(e) => setAvailability(e.target.value)}
                className="w-full subtle-box px-3 py-2"
              >
                <option value="Immediate">Immediate</option>
                <option value="Within 48 hours">Within 48 hours</option>
              </select>
            </div>
          </div>

          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={excludeHazards}
              onChange={(e) => setExcludeHazards(e.target.checked)}
            />
            <span>Apply hard exclusion for flagged hazardous or contaminated lots</span>
          </label>

          {(user.role === 'buyer' || user.role === 'admin') && (
            <button
              type="submit"
              className="w-full py-2.5 rounded-xl text-white font-semibold cursor-pointer"
              style={{ background: 'var(--accent-green)' }}
            >
              Save Requirement & Calculate Matches
            </button>
          )}
        </form>
      </div>

      <div className="lg:col-span-6 surface-card p-6 animate-enter delay-2 space-y-3">
        <h2 className="text-base font-semibold">Saved Requirements ({reqs.length})</h2>
        {reqs.length === 0 ? (
          <div className="subtle-box p-4 text-xs" style={{ color: 'var(--text-secondary)' }}>
            No saved requirements yet.
          </div>
        ) : (
          reqs.map((r) => (
            <div key={r.id} className="subtle-box p-4 text-xs space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="font-semibold">
                  {r.id} — {r.material_category} / {r.subtype || 'Any'}
                </div>
                <span className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                  {r.min_quantity_kg}–{r.max_quantity_kg} kg
                </span>
              </div>
              <div style={{ color: 'var(--text-secondary)' }}>{r.required_specs}</div>
              <button
                type="button"
                onClick={() => navigate(`/matching?req=${r.id}`)}
                className="px-3 py-1.5 rounded-lg text-white font-semibold cursor-pointer"
                style={{ background: 'var(--accent-green)' }}
              >
                View Weighted Matches →
              </button>
            </div>
          ))
        )}
      </div>
    </main>
  );
}
