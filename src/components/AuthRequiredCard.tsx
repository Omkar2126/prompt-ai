import { useNavigate } from 'react-router-dom';

interface AuthRequiredCardProps {
  title?: string;
  message: string;
  ctaLabel?: string;
}

export default function AuthRequiredCard({
  title,
  message,
  ctaLabel = 'Sign In',
}: AuthRequiredCardProps) {
  const navigate = useNavigate();

  return (
    <main className="px-6 md:px-8 pb-10">
      <div className="surface-card p-6 animate-enter text-xs space-y-3 max-w-xl">
        {title && <h2 className="text-base font-semibold">{title}</h2>}
        <p style={{ color: 'var(--text-secondary)' }}>{message}</p>
        <button
          type="button"
          onClick={() => navigate('/login')}
          className="px-4 py-2 rounded-xl text-white font-semibold cursor-pointer"
          style={{ background: 'var(--accent-green)' }}
        >
          {ctaLabel}
        </button>
      </div>
    </main>
  );
}
