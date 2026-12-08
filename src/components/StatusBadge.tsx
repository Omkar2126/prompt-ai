interface StatusBadgeProps {
  status: string;
}

const STYLE_MAP: Record<string, { bg: string; color: string; label?: string }> = {
  verified: { bg: 'var(--accent-mint)', color: 'var(--text-emerald)' },
  reuse_verified: { bg: 'var(--accent-mint)', color: 'var(--text-emerald)' },
  accepted: { bg: 'var(--accent-mint)', color: 'var(--text-emerald)' },
  receipt_confirmed: { bg: 'var(--accent-mint)', color: 'var(--text-emerald)' },
  resolved: { bg: 'var(--accent-mint)', color: 'var(--text-emerald)' },
  claimed: { bg: 'rgba(16, 185, 129, 0.16)', color: 'var(--text-emerald)' },
  pending_verification: { bg: 'rgba(245, 158, 11, 0.16)', color: 'var(--text-amber)' },
  pending: { bg: 'rgba(245, 158, 11, 0.16)', color: 'var(--text-amber)' },
  changes_requested: { bg: 'rgba(245, 158, 11, 0.16)', color: 'var(--text-amber)' },
  reuse_submitted: { bg: 'rgba(59, 130, 246, 0.16)', color: '#3b82f6' },
  collector_assigned: { bg: 'rgba(59, 130, 246, 0.16)', color: '#3b82f6' },
  delivered: { bg: 'rgba(59, 130, 246, 0.16)', color: '#3b82f6' },
  reserved: { bg: 'rgba(168, 85, 247, 0.16)', color: '#a855f7' },
  rejected: { bg: 'rgba(239, 68, 68, 0.16)', color: '#ef4444' },
  disputed: { bg: 'rgba(239, 68, 68, 0.16)', color: '#ef4444' },
  open: { bg: 'rgba(239, 68, 68, 0.16)', color: '#ef4444' },
};

export default function StatusBadge({ status }: StatusBadgeProps) {
  const style = STYLE_MAP[status] || {
    bg: 'var(--bg-subtle)',
    color: 'var(--text-secondary)',
  };

  return (
    <span
      className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-medium capitalize"
      style={{ background: style.bg, color: style.color }}
    >
      {status.replace(/_/g, ' ')}
    </span>
  );
}
