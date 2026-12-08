import { ArrowRight, Building2, CheckSquare, FilePlus2, Handshake, Shield, Store, Truck } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import StatusBadge from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';
import type { Offer, ScrapLot, Transaction } from '../types';

export default function RoleDashboardPage() {
  const { user, organization } = useAuth();
  const navigate = useNavigate();

  const [lots, setLots] = useState<ScrapLot[]>([]);
  const [offers, setOffers] = useState<Offer[]>([]);
  const [txs, setTxs] = useState<Transaction[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!user) {
      setLoading(false);
      return;
    }
    const load = async () => {
      setLoading(true);
      try {
        const [lotsRes, offersRes, txRes] = await Promise.all([
          user.role === 'generator' ? api.listMyLots() : api.listLots(),
          api.listOffers(),
          api.listTransactions(),
        ]);
        setLots(lotsRes.lots);
        setOffers(offersRes.offers);
        setTxs(txRes.transactions);
      } catch {
        // Handled cleanly
      } finally {
        setLoading(false);
      }
    };
    void load();
  }, [user]);

  if (!user) {
    return (
      <main className="px-6 md:px-8 pb-10">
        <div className="surface-card p-6 animate-enter space-y-3 text-xs">
          <h2 className="text-base font-semibold">Sign in to access your Role-Based Dashboard</h2>
          <p style={{ color: 'var(--text-secondary)' }}>
            Dedicated operational dashboards are enforced for Generator, Manufacturer/Buyer, Collector, and Admin/Verifier accounts.
          </p>
          <button
            type="button"
            onClick={() => navigate('/login')}
            className="px-4 py-2 rounded-xl text-white font-semibold cursor-pointer"
            style={{ background: 'var(--accent-green)' }}
          >
            Open Sign In / Role Demo
          </button>
        </div>
      </main>
    );
  }

  const roleActions = {
    generator: [
      { label: 'Create New Waste Listing', to: '/listings/new', Icon: FilePlus2 },
      { label: 'Manage My Listings & Drafts', to: '/listings/mine', Icon: Building2 },
      { label: 'Review Buyer Offers', to: '/offers', Icon: Handshake },
      { label: 'AI Material Screening', to: '/ai-screening', Icon: CheckSquare },
    ],
    buyer: [
      { label: 'Browse Verified Marketplace', to: '/marketplace', Icon: Store },
      { label: 'Submit Buyer Requirements', to: '/requirements', Icon: CheckSquare },
      { label: 'View Matching Scores', to: '/matching', Icon: ArrowRight },
      { label: 'Confirm Receipt & Reuse Proof', to: '/transactions', Icon: Handshake },
    ],
    collector: [
      { label: 'View Assigned Pickup Tasks', to: '/collector', Icon: Truck },
      { label: 'Traceability Timeline', to: '/traceability', Icon: ArrowRight },
      { label: 'Active Transactions', to: '/transactions', Icon: Building2 },
      { label: 'Environmental Impact', to: '/impact', Icon: CheckSquare },
    ],
    admin: [
      { label: 'Verify Pending Scrap Listings', to: '/verification', Icon: CheckSquare },
      { label: 'Admin Panel & Disputes', to: '/admin', Icon: Shield },
      { label: 'Traceability Audit Feed', to: '/traceability', Icon: ArrowRight },
      { label: 'Impact Dashboard', to: '/impact', Icon: Building2 },
    ],
  }[user.role];

  return (
    <main className="px-6 md:px-8 pb-10 space-y-5">
      <div className="surface-card p-5 animate-enter delay-1 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="text-[11px] uppercase tracking-wider text-emerald-400 font-semibold">
            {user.role} Workspace
          </div>
          <h2 className="text-lg font-semibold mt-0.5">{organization?.name || user.full_name}</h2>
          <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
            {organization
              ? `${organization.industry_sector} · ${organization.cluster_location}, ${organization.region}`
              : 'Complete organization onboarding to attach cluster & registration details.'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => navigate('/onboarding')}
          className="px-3.5 py-2 rounded-xl subtle-box text-xs font-medium cursor-pointer"
        >
          {organization ? 'Edit Organization' : 'Complete Onboarding'}
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {roleActions.map(({ label, to, Icon }, idx) => (
          <button
            key={to}
            type="button"
            onClick={() => navigate(to)}
            className={`surface-card p-4 text-left animate-enter delay-${idx + 1} flex items-center justify-between gap-3 cursor-pointer`}
          >
            <div>
              <div className="text-xs font-semibold">{label}</div>
              <div className="text-[11px] mt-1" style={{ color: 'var(--text-secondary)' }}>
                Open workflow →
              </div>
            </div>
            <div className="w-9 h-9 rounded-lg subtle-box flex items-center justify-center shrink-0">
              <Icon className="w-4 h-4 text-emerald-500" />
            </div>
          </button>
        ))}
      </div>

      {loading ? (
        <div className="surface-card p-6 text-xs" style={{ color: 'var(--text-secondary)' }}>
          Loading live workspace records...
        </div>
      ) : (
        <div className="grid lg:grid-cols-2 gap-4">
          <div className="surface-card p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">
                {user.role === 'generator' ? 'My Recent Listings' : 'Material Lots Snapshot'}
              </h3>
              <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                {lots.length} total
              </span>
            </div>
            {lots.slice(0, 4).map((lot) => (
              <div
                key={lot.id}
                onClick={() => navigate(`/materials/${lot.id}`)}
                className="subtle-box p-3 flex items-center justify-between gap-2 text-xs cursor-pointer hover:border-emerald-500/40"
              >
                <div className="min-w-0">
                  <div className="font-semibold truncate">{lot.title}</div>
                  <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                    {lot.id} · {lot.quantity_kg} {lot.unit} · {lot.region}
                  </div>
                </div>
                <StatusBadge status={lot.status} />
              </div>
            ))}
          </div>

          <div className="surface-card p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">Active Transactions & Offers</h3>
              <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                {txs.length} tx · {offers.length} offers
              </span>
            </div>
            {txs.length === 0 ? (
              <div className="subtle-box p-4 text-xs" style={{ color: 'var(--text-secondary)' }}>
                No active transactions yet.
              </div>
            ) : (
              txs.slice(0, 4).map((tx) => (
                <div
                  key={tx.id}
                  onClick={() => navigate(user.role === 'collector' ? '/collector' : '/transactions')}
                  className="subtle-box p-3 flex items-center justify-between gap-2 text-xs cursor-pointer hover:border-emerald-500/40"
                >
                  <div className="min-w-0">
                    <div className="font-semibold truncate">
                      {tx.id} — {tx.lot_title || tx.lot_id}
                    </div>
                    <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                      {tx.agreed_quantity_kg} kg · {tx.buyer_company}
                    </div>
                  </div>
                  <StatusBadge status={tx.status} />
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </main>
  );
}
