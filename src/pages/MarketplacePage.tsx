import { Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import StatusBadge from '../components/StatusBadge';
import type { ScrapLot } from '../types';

export default function MarketplacePage() {
  const navigate = useNavigate();
  const [lots, setLots] = useState<ScrapLot[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('');
  const [region, setRegion] = useState('');
  const [condition, setCondition] = useState('');
  const [minQty, setMinQty] = useState('');

  const fetchMarketplace = async () => {
    setLoading(true);
    try {
      const res = await api.listLots({
        marketplace_only: true,
        q: q || undefined,
        category: category || undefined,
        region: region || undefined,
        condition: condition || undefined,
        min_qty: minQty ? Number(minQty) : undefined,
      });
      setLots(res.lots);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchMarketplace();
  }, [category, region]);

  return (
    <main className="px-6 md:px-8 pb-10 space-y-5">
      <div className="surface-card p-4 animate-enter delay-1 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 text-xs">
        <div className="lg:col-span-2 relative flex items-center">
          <Search className="w-3.5 h-3.5 absolute left-3 opacity-60" aria-hidden="true" />
          <input
            aria-label="Search material name or alloy"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search material name or alloy..."
            className="w-full subtle-box pl-8 pr-3 py-2"
          />
        </div>
        <select
          aria-label="Filter by category"
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          className="subtle-box px-3 py-2"
        >
          <option value="">All Categories</option>
          <option value="Metal">Metal</option>
          <option value="Plastic">Plastic</option>
          <option value="Packaging">Packaging</option>
          <option value="Textile">Textile</option>
        </select>
        <input
          aria-label="Filter by region"
          value={region}
          onChange={(e) => setRegion(e.target.value)}
          placeholder="Region (e.g. Pune)"
          className="subtle-box px-3 py-2"
        />
        <input
          aria-label="Filter by condition"
          value={condition}
          onChange={(e) => setCondition(e.target.value)}
          placeholder="Condition (e.g. dry)"
          className="subtle-box px-3 py-2"
        />
        <div className="flex gap-2">
          <input
            aria-label="Minimum quantity in kg"
            type="number"
            value={minQty}
            onChange={(e) => setMinQty(e.target.value)}
            placeholder="Min kg"
            className="w-full subtle-box px-3 py-2"
          />
          <button
            type="button"
            onClick={() => void fetchMarketplace()}
            className="px-3.5 py-2 rounded-xl text-white font-semibold cursor-pointer shrink-0"
            style={{ background: 'var(--accent-green)' }}
          >
            Filter
          </button>
        </div>
      </div>

      {loading ? (
        <div className="surface-card p-6 text-xs" style={{ color: 'var(--text-secondary)' }}>
          Loading verified industrial marketplace listings...
        </div>
      ) : lots.length === 0 ? (
        <div className="surface-card p-6 text-xs space-y-2">
          <div className="font-semibold">No verified listings match these filters</div>
          <div style={{ color: 'var(--text-secondary)' }}>
            Only human-verified, non-restricted listings appear in the public marketplace.
          </div>
        </div>
      ) : (
        <div className="grid md:grid-cols-2 gap-4">
          {lots.map((lot, idx) => (
            <div key={lot.id} className={`surface-card p-5 animate-enter delay-${(idx % 4) + 1} space-y-3`}>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] uppercase tracking-wider text-emerald-700 dark:text-emerald-400 font-semibold">
                      {lot.category} · {lot.verified_grade || lot.subtype}
                    </span>
                    <StatusBadge status={lot.status} />
                  </div>
                  <h3 className="text-base font-semibold mt-1">{lot.title}</h3>
                </div>
                <span
                  className="px-2.5 py-1 rounded-lg text-xs font-bold shrink-0"
                  style={{ background: 'var(--accent-mint)', color: '#16a34a' }}
                >
                  {lot.quantity_kg} {lot.unit}
                </span>
              </div>

              <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                {lot.tester_notes || lot.description || lot.condition_notes}
              </p>

              <div className="subtle-box p-2.5 text-[11px] flex flex-wrap justify-between gap-2">
                <span>Source: {lot.generator_company}</span>
                <span>
                  {lot.region} · Purity: {lot.purity_percent ? `${lot.purity_percent}%` : 'QA Verified'}
                </span>
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => navigate(`/materials/${lot.id}`)}
                  className="flex-1 py-2.5 rounded-xl text-xs font-semibold text-white cursor-pointer"
                  style={{ background: 'var(--accent-green)' }}
                >
                  Inspect Specs & Submit Offer
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </main>
  );
}
