import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import AuthRequiredCard from '../components/AuthRequiredCard';
import FeedbackBanner from '../components/FeedbackBanner';
import { useAuth } from '../context/AuthContext';

export default function OnboardingPage() {
  const { user, organization, refreshSession } = useAuth();
  const navigate = useNavigate();

  const [name, setName] = useState(organization?.name || '');
  const [sector, setSector] = useState(organization?.industry_sector || 'Metal Fabrication & CNC');
  const [cluster, setCluster] = useState(organization?.cluster_location || 'Chakan MIDC Phase II');
  const [region, setRegion] = useState(organization?.region || 'Pune');
  const [regNo, setRegNo] = useState(organization?.registration_no || 'IND-REG-2026');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  if (!user) {
    return (
      <AuthRequiredCard
        message="Please sign in before completing organization onboarding."
        ctaLabel="Go to Sign In"
      />
    );
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setSavedMsg(null);
    try {
      await api.onboardOrg({
        name,
        industry_sector: sector,
        cluster_location: cluster,
        region,
        registration_no: regNo,
      });
      await refreshSession();
      setSavedMsg('Organization profile saved and linked to your account.');
      setTimeout(() => navigate('/dashboard'), 700);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save organization');
    } finally {
      setSaving(false);
    }
  };

  return (
    <main className="px-6 md:px-8 pb-10">
      <div className="surface-card max-w-2xl p-6 animate-enter delay-1 space-y-4">
        <div>
          <h2 className="text-base font-semibold">Industrial Organization Onboarding</h2>
          <p className="text-xs mt-1" style={{ color: 'var(--text-secondary)' }}>
            Account: {user.full_name} · Role: <strong className="capitalize">{user.role}</strong>
          </p>
        </div>

        <FeedbackBanner error={error} notice={savedMsg} />

        <form onSubmit={handleSubmit} className="space-y-3 text-xs">
          <div>
            <label htmlFor="org-name" className="block mb-1" style={{ color: 'var(--text-secondary)' }}>
              Organization Legal Name
            </label>
            <input
              id="org-name"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g., Sahyadri Precision Metals Pvt Ltd"
              className="w-full subtle-box px-3 py-2"
            />
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="org-sector" className="block mb-1" style={{ color: 'var(--text-secondary)' }}>
                Industry Sector
              </label>
              <input
                id="org-sector"
                required
                value={sector}
                onChange={(e) => setSector(e.target.value)}
                className="w-full subtle-box px-3 py-2"
              />
            </div>
            <div>
              <label htmlFor="org-regno" className="block mb-1" style={{ color: 'var(--text-secondary)' }}>
                Registration / GST ID
              </label>
              <input
                id="org-regno"
                required
                value={regNo}
                onChange={(e) => setRegNo(e.target.value)}
                className="w-full subtle-box px-3 py-2"
              />
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="org-cluster" className="block mb-1" style={{ color: 'var(--text-secondary)' }}>
                Industrial Cluster / Site
              </label>
              <input
                id="org-cluster"
                required
                value={cluster}
                onChange={(e) => setCluster(e.target.value)}
                className="w-full subtle-box px-3 py-2"
              />
            </div>
            <div>
              <label htmlFor="org-region" className="block mb-1" style={{ color: 'var(--text-secondary)' }}>
                Region / City Band
              </label>
              <input
                id="org-region"
                required
                value={region}
                onChange={(e) => setRegion(e.target.value)}
                className="w-full subtle-box px-3 py-2"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="px-5 py-2.5 rounded-xl text-white font-semibold cursor-pointer disabled:opacity-60"
            style={{ background: 'var(--accent-green)' }}
          >
            {saving ? 'Saving Organization...' : 'Save Organization & Open Dashboard'}
          </button>
        </form>
      </div>
    </main>
  );
}
