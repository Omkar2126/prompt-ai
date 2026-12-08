import {
  Activity,
  BarChart3,
  Building2,
  CheckSquare,
  ClipboardList,
  Cpu,
  FilePlus2,
  GitBranch,
  Handshake,
  Home,
  LayoutDashboard,
  LogIn,
  LogOut,
  Plus,
  Recycle,
  Shield,
  Sparkles,
  Store,
  Truck,
} from 'lucide-react';
import { NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

interface SidebarRailProps {
  onOpenModal: () => void;
}

const NAV_LINKS = [
  { to: '/', label: 'Overview & Landing', Icon: Home },
  { to: '/dashboard', label: 'Role Dashboard', Icon: LayoutDashboard },
  { to: '/marketplace', label: 'Industrial Marketplace', Icon: Store },
  { to: '/listings/new', label: 'Create Waste Listing', Icon: FilePlus2 },
  { to: '/listings/mine', label: 'My Listings', Icon: ClipboardList },
  { to: '/ai-screening', label: 'AI Material Screening', Icon: Cpu },
  { to: '/verification', label: 'Quality Verification Panel', Icon: CheckSquare },
  { to: '/requirements', label: 'Buyer Requirements', Icon: Sparkles },
  { to: '/matching', label: 'Matching Results', Icon: Activity },
  { to: '/offers', label: 'Buyer Offers', Icon: Handshake },
  { to: '/transactions', label: 'Transaction Tracking', Icon: Building2 },
  { to: '/collector', label: 'Collector Tasks', Icon: Truck },
  { to: '/traceability', label: 'Traceability Timeline', Icon: GitBranch },
  { to: '/impact', label: 'Environmental Impact', Icon: BarChart3 },
  { to: '/admin', label: 'Admin Panel', Icon: Shield },
];

export default function SidebarRail({ onOpenModal }: SidebarRailProps) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const initials = user
    ? user.full_name
        .split(' ')
        .slice(0, 2)
        .map((p) => p[0])
        .join('')
        .toUpperCase()
    : 'EL';

  return (
    <aside className="nav-rail min-h-screen flex flex-col items-center py-4 justify-between sticky top-0 h-screen z-30 select-none overflow-y-auto">
      <div className="flex flex-col items-center gap-4">
        <button
          type="button"
          onClick={() => navigate('/')}
          className="text-white font-bold text-xs tracking-tight flex flex-col items-center gap-1 cursor-pointer"
          title="ECO LOOP CHAIN"
          aria-label="ECO LOOP CHAIN home"
        >
          <div className="w-9 h-9 rounded-xl bg-white/15 flex items-center justify-center border border-white/20">
            <Recycle className="w-5 h-5 text-emerald-200" aria-hidden="true" />
          </div>
          <span className="text-[10px] font-semibold tracking-wider opacity-90">EcoLoop</span>
        </button>

        <nav aria-label="Workspace Navigation" className="flex flex-col items-center gap-1.5 mt-1">
          {NAV_LINKS.map(({ to, label, Icon }) => (
            <NavLink
              key={to}
              to={to}
              end={to === '/'}
              title={label}
              aria-label={label}
              className={({ isActive }) => `rail-btn ${isActive ? 'active' : ''}`}
            >
              <Icon className="w-4 h-4" aria-hidden="true" />
            </NavLink>
          ))}
        </nav>
      </div>

      <div className="flex flex-col items-center gap-2.5 pt-4">
        <button
          type="button"
          onClick={onOpenModal}
          className="rail-btn bg-emerald-400/20 text-emerald-100"
          title="Quick Upload Scrap Lot"
          aria-label="Quick Upload Scrap Lot"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
        </button>

        {user ? (
          <button
            type="button"
            onClick={() => {
              logout();
              navigate('/login');
            }}
            className="rail-btn"
            title={`Signed in as ${user.full_name} (${user.role}) — Click to sign out`}
            aria-label="Sign out"
          >
            <LogOut className="w-4 h-4" aria-hidden="true" />
          </button>
        ) : (
          <button
            type="button"
            onClick={() => navigate('/login')}
            className="rail-btn"
            title="Login / Register"
            aria-label="Login or Register"
          >
            <LogIn className="w-4 h-4" aria-hidden="true" />
          </button>
        )}

        <button
          type="button"
          onClick={() => navigate(user ? '/onboarding' : '/login')}
          className="w-8 h-8 rounded-full bg-emerald-200 text-emerald-950 font-bold text-xs flex items-center justify-center shadow cursor-pointer"
          title={user ? `${user.full_name} (${user.role})` : 'Sign in'}
          aria-label={user ? `Profile for ${user.full_name}` : 'Sign in'}
        >
          {initials}
        </button>
      </div>
    </aside>
  );
}
