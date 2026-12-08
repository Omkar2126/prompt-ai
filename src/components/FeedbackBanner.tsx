interface FeedbackBannerProps {
  error?: string | null;
  notice?: string | null;
}

export default function FeedbackBanner({ error, notice }: FeedbackBannerProps) {
  return (
    <>
      {error && (
        <div
          role="alert"
          aria-live="assertive"
          className="surface-card px-4 py-3 text-xs text-red-700 dark:text-red-400 border border-red-500/30"
        >
          {error}
        </div>
      )}
      {notice && (
        <div
          role="status"
          aria-live="polite"
          className="surface-card px-4 py-3 text-xs font-medium"
          style={{ background: 'var(--accent-mint)', color: 'var(--text-emerald)' }}
        >
          {notice}
        </div>
      )}
    </>
  );
}
