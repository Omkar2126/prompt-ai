interface StatusBadgeProps {
  status: string;
}

const STYLE_MAP: Record<string, { bg: string; color: string; label?: string }> = {
  verified: { bg: 'var(--accent-mint)', color: '#16a34a' },
  reuse_verified: { bg: 'var(--accent-mint)', color: '#16a34a' },
  accepted: { bg: 'var(--accent-mint)', color: '#16a34a' },
  receipt_confirmed: { bg: 'var(--accent-mint)', color: '#16a34a' },
  resolved: { bg: 'var(--accent-mint)', color: '#16a34a' },
  claimed: { bg: 'rgba(16, 185, 129, 0.16)', color: '#10b981' },
  pending_verification: { bg: 'rgba(245, 158, 11, 0.16)', color: '#f59e0b' },
  pending: { bg: 'rgba(245, 158, 11, 0.16)', color: '#f59e0b' },
  changes_requested: { bg: 'rgba(245, 158, 11, 0.16)', color: '#f59e0b' },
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
