import { ShieldCheck } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import FeedbackBanner from '../components/FeedbackBanner';
import { useAuth } from '../context/AuthContext';
import type { UserRole } from '../types';

const DEMO_ACCOUNTS: { role: UserRole; label: string; email: string; desc: string }[] = [
  {
    role: 'generator',
    label: 'Generator (Company A)',
    email: 'generator@ecoloop.demo',
    desc: 'Precision Fab Works · Publish listings & accept offers',
  },
  {
    role: 'buyer',
    label: 'Manufacturer / Buyer',
    email: 'buyer@ecoloop.demo',
    desc: 'Deccan Foundry · Match requirements, submit offers & reuse proof',
  },
  {
    role: 'collector',
    label: 'Collector Partner',
    email: 'collector@ecoloop.demo',
    desc: 'GreenHaul Logistics · Pickup tasks, actual weight & handover',
  },
  {
    role: 'admin',
    label: 'Admin / QA Verifier',
    email: 'admin@ecoloop.demo',
    desc: 'EcoLoop QA Lab · Verify listings, reuse evidence & disputes',
  },
];

export default function AuthPage() {
  const { login, register } = useAuth();
  const navigate = useNavigate();

  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('generator@ecoloop.demo');
  const [password, setPassword] = useState('EcoLoopDemo@2026');
  const [fullName, setFullName] = useState('');
  const [role, setRole] = useState<UserRole>('generator');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      if (mode === 'login') {
        await login(email, password);
        navigate('/dashboard');
      } else {
        await register({ email, password, full_name: fullName, role });
        navigate('/onboarding');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setLoading(false);
    }
  };

  const handleDemoSignIn = async (demoEmail: string) => {
    setLoading(true);
    setError(null);
    try {
      await login(demoEmail, 'EcoLoopDemo@2026');
      navigate('/dashboard');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Demo login failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="px-6 md:px-8 pb-10 grid lg:grid-cols-12 gap-5">
      <div className="lg:col-span-6 surface-card p-6 animate-enter delay-1 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold">
            {mode === 'login' ? 'Sign In to ECO LOOP CHAIN' : 'Register New Industrial Account'}
          </h2>
          <div className="flex gap-1.5 text-xs" role="tablist" aria-label="Authentication mode">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'login'}
              onClick={() => setMode('login')}
              className={`px-3 py-1 rounded-lg cursor-pointer ${mode === 'login' ? 'text-white font-semibold' : 'subtle-box'}`}
              style={mode === 'login' ? { background: 'var(--accent-green)' } : undefined}
            >
              Login
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'register'}
              onClick={() => setMode('register')}
              className={`px-3 py-1 rounded-lg cursor-pointer ${mode === 'register' ? 'text-white font-semibold' : 'subtle-box'}`}
              style={mode === 'register' ? { background: 'var(--accent-green)' } : undefined}
            >
              Register
            </button>
          </div>
        </div>

        <FeedbackBanner error={error} />

        <form onSubmit={handleSubmit} className="space-y-3 text-xs">
          {mode === 'register' && (
            <>
              <div>
                <label htmlFor="auth-fullname" className="block mb-1" style={{ color: 'var(--text-secondary)' }}>
                  Full Name
                </label>
                <input
                  id="auth-fullname"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="e.g., Vikram Joshi"
                  className="w-full subtle-box px-3 py-2"
                />
              </div>
              <div>
                <label htmlFor="auth-role" className="block mb-1" style={{ color: 'var(--text-secondary)' }}>
                  Ecosystem Role
                </label>
                <select
                  id="auth-role"
                  value={role}
                  onChange={(e) => setRole(e.target.value as UserRole)}
                  className="w-full subtle-box px-3 py-2"
                >
                  <option value="generator">Generator (Waste-Releasing Industry)</option>
                  <option value="buyer">Manufacturer / Buyer</option>
                  <option value="collector">Collector / Recovery Partner</option>
                </select>
              </div>
            </>
          )}

          <div>
            <label htmlFor="auth-email" className="block mb-1" style={{ color: 'var(--text-secondary)' }}>
              Work Email
            </label>
            <input
              id="auth-email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full subtle-box px-3 py-2"
            />
          </div>

          <div>
            <label htmlFor="auth-password" className="block mb-1" style={{ color: 'var(--text-secondary)' }}>
              Password {mode === 'register' ? '(min 8 characters)' : ''}
            </label>
            <input
              id="auth-password"
              type="password"
              required
              minLength={mode === 'register' ? 8 : 1}
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full subtle-box px-3 py-2"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 rounded-xl text-white font-semibold cursor-pointer disabled:opacity-60"
            style={{ background: 'var(--accent-green)' }}
          >
            {loading ? 'Authenticating...' : mode === 'login' ? 'Sign In' : 'Create Account & Continue'}
          </button>
        </form>
      </div>

      <div className="lg:col-span-6 surface-card p-6 animate-enter delay-2 space-y-4">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-emerald-500" aria-hidden="true" />
          <h2 className="text-base font-semibold">Judge & Multi-Role Demo Sign-In</h2>
        </div>
        <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
          Clearly labelled demonstration accounts backed by role-enforced JWT authentication (password: <code>EcoLoopDemo@2026</code>). Admin accounts are pre-provisioned and cannot be self-registered.
        </p>

        <div className="space-y-2.5">
          {DEMO_ACCOUNTS.map((acc) => (
            <button
              key={acc.role}
              type="button"
              disabled={loading}
              onClick={() => void handleDemoSignIn(acc.email)}
              className="w-full subtle-box p-3.5 text-left flex items-center justify-between gap-3 hover:border-emerald-500/40 cursor-pointer"
            >
              <div>
                <div className="text-xs font-semibold">{acc.label}</div>
                <div className="text-[11px] mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                  {acc.desc}
                </div>
              </div>
              <span
                className="px-2.5 py-1 rounded-lg text-[11px] font-semibold shrink-0"
                style={{ background: 'var(--accent-mint)', color: 'var(--text-emerald)' }}
              >
                Sign In →
              </span>
            </button>
          ))}
        </div>
      </div>
    </main>
  );
}
