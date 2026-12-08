import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api/client';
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
      <main className="px-6 md:px-8 pb-10">
        <div className="surface-card p-6 text-xs space-y-3">
          <div>Please sign in before completing organization onboarding.</div>
          <button
            type="button"
            onClick={() => navigate('/login')}
            className="px-4 py-2 rounded-xl text-white font-semibold cursor-pointer"
            style={{ background: 'var(--accent-green)' }}
          >
            Go to Sign In
          </button>
        </div>
      </main>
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

        {error && (
          <div className="text-xs px-3 py-2 rounded-lg bg-red-500/15 text-red-400 border border-red-500/30">
            {error}
          </div>
        )}
        {savedMsg && (
          <div
            className="text-xs px-3 py-2 rounded-lg font-medium"
            style={{ background: 'var(--accent-mint)', color: '#16a34a' }}
          >
            {savedMsg}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3 text-xs">
          <div>
            <label className="block mb-1" style={{ color: 'var(--text-secondary)' }}>
              Organization Legal Name
            </label>
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g., Sahyadri Precision Metals Pvt Ltd"
              className="w-full subtle-box px-3 py-2 focus:outline-none"
            />
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className="block mb-1" style={{ color: 'var(--text-secondary)' }}>
                Industry Sector
              </label>
              <input
                required
                value={sector}
                onChange={(e) => setSector(e.target.value)}
                className="w-full subtle-box px-3 py-2 focus:outline-none"
              />
            </div>
            <div>
              <label className="block mb-1" style={{ color: 'var(--text-secondary)' }}>
                Registration / GST ID
              </label>
              <input
                required
                value={regNo}
                onChange={(e) => setRegNo(e.target.value)}
                className="w-full subtle-box px-3 py-2 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className="block mb-1" style={{ color: 'var(--text-secondary)' }}>
                Industrial Cluster / Site
              </label>
              <input
                required
                value={cluster}
                onChange={(e) => setCluster(e.target.value)}
                className="w-full subtle-box px-3 py-2 focus:outline-none"
              />
            </div>
            <div>
              <label className="block mb-1" style={{ color: 'var(--text-secondary)' }}>
                Region / City Band
              </label>
              <input
                required
                value={region}
                onChange={(e) => setRegion(e.target.value)}
                className="w-full subtle-box px-3 py-2 focus:outline-none"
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
