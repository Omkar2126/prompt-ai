import { Moon, Sun, Upload, UserCheck } from 'lucide-react';
import type { MouseEvent } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

interface HeaderProps {
  title: string;
  subtitle: string;
  isDark: boolean;
  onToggleTheme: (event: MouseEvent<HTMLButtonElement>) => void;
  onOpenModal: () => void;
}

export default function Header({ title, subtitle, isDark, onToggleTheme, onOpenModal }: HeaderProps) {
  const { user } = useAuth();

  return (
    <header className="px-6 md:px-8 pt-6 pb-4 flex flex-wrap items-start justify-between gap-4">
      <div>
        <h1 className="text-2xl md:text-[26px] font-semibold tracking-tight">{title}</h1>
        <p className="text-xs mt-1" style={{ color: 'var(--text-secondary)' }}>
          {subtitle}
        </p>
      </div>

      <div className="flex items-center gap-2.5 flex-wrap">
        <span className="hidden sm:inline-flex items-center gap-1.5 text-[11px] font-medium px-3 py-1.5 rounded-full subtle-box">
          <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
          Copper · Aluminium · Steel · Polymers
        </span>

        {user ? (
          <Link
            to="/dashboard"
            className="inline-flex items-center gap-1.5 text-[11px] font-medium px-3 py-1.5 rounded-full subtle-box hover:border-emerald-500/40"
          >
            <UserCheck className="w-3.5 h-3.5 text-emerald-500" />
            <span className="capitalize">{user.role}</span>
            <span style={{ color: 'var(--text-secondary)' }}>· {user.org_name || user.full_name}</span>
          </Link>
        ) : (
          <Link
            to="/login"
            className="inline-flex items-center gap-1.5 text-[11px] font-medium px-3 py-1.5 rounded-full subtle-box hover:border-emerald-500/40"
          >
            Sign In / Role Demo
          </Link>
        )}

        <button
          type="button"
          onClick={onToggleTheme}
          className="w-9 h-9 rounded-full subtle-box flex items-center justify-center hover:scale-105 transition cursor-pointer"
          title="Switch Light / Dark Theme"
          aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
          aria-pressed={!isDark}
        >
          {isDark ? <Sun className="w-4 h-4" aria-hidden="true" /> : <Moon className="w-4 h-4" aria-hidden="true" />}
        </button>

        <button
          type="button"
          onClick={onOpenModal}
          className="px-3.5 py-2 rounded-xl text-xs font-medium text-white flex items-center gap-1.5 shadow-sm transition cursor-pointer"
          style={{ backgroundColor: 'var(--accent-green)' }}
        >
          <Upload className="w-3.5 h-3.5" aria-hidden="true" />
          Upload Scrap Lot
        </button>
      </div>
    </header>
  );
}
