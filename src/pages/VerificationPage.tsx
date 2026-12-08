import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import FeedbackBanner from '../components/FeedbackBanner';
import StatusBadge from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';
import type { ScrapLot } from '../types';

export default function VerificationPage() {
  const { user } = useAuth();
  const navigate = useNavigate();

  const [taskView, setTaskView] = useState<'list' | 'board'>('list');
  const [indicatorStyle, setIndicatorStyle] = useState({ width: 92, left: 0 });
  const listBtnRef = useRef<HTMLButtonElement | null>(null);
  const boardBtnRef = useRef<HTMLButtonElement | null>(null);

  const [lots, setLots] = useState<ScrapLot[]>([]);
  const [gradeMap, setGradeMap] = useState<Record<string, string>>({});
  const [purityMap, setPurityMap] = useState<Record<string, string>>({});
  const [notesMap, setNotesMap] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  useLayoutEffect(() => {
    const activeBtn = taskView === 'list' ? listBtnRef.current : boardBtnRef.current;
    if (activeBtn) {
      setIndicatorStyle({
        width: activeBtn.offsetWidth,
        left: taskView === 'list' ? 0 : activeBtn.offsetLeft,
      });
    }
  }, [taskView]);

  const loadLots = async () => {
    try {
      const res = await api.listLots();
      setLots(res.lots);
    } catch {
      // Handled gracefully
    }
  };

  useEffect(() => {
    void loadLots();
  }, []);

  const handleVerify = async (lot: ScrapLot, approve: boolean) => {
    setError(null);
    try {
      await api.verifyLot(lot.id, {
        verified_grade: gradeMap[lot.id] || `Grade A / ${lot.subtype || lot.category}`,
        purity_percent: Number(purityMap[lot.id] || '98'),
        tester_notes: notesMap[lot.id] || 'QA physical & moisture inspection passed.',
        approve,
      });
      await loadLots();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification failed');
    }
  };

  const pendingLots = lots.filter((l) => l.status === 'pending_verification');
  const verifiedLots = lots.filter((l) => l.status === 'verified' || l.status === 'reserved' || l.status === 'claimed');

  return (
    <main className="px-6 md:px-8 pb-10 space-y-5">
      <div className="tab-bar flex items-center justify-between pb-2">
        <div className="flex items-center gap-6 relative" role="tablist" aria-label="Verification view">
          <button
            ref={listBtnRef}
            type="button"
            role="tab"
            aria-selected={taskView === 'list'}
            onClick={() => setTaskView('list')}
            className="text-xs font-semibold pb-2 cursor-pointer"
            style={{ color: taskView === 'list' ? 'var(--text-primary)' : 'var(--text-secondary)' }}
          >
            Tester Checklist
          </button>
          <button
            ref={boardBtnRef}
            type="button"
            role="tab"
            aria-selected={taskView === 'board'}
            onClick={() => setTaskView('board')}
            className="text-xs font-semibold pb-2 cursor-pointer"
            style={{ color: taskView === 'board' ? 'var(--text-primary)' : 'var(--text-secondary)' }}
          >
            Bridge Pipeline
          </button>
          <div
            className="tab-indicator"
            style={{
              width: `${indicatorStyle.width}px`,
              transform: `translateX(${indicatorStyle.left}px)`,
            }}
          />
        </div>
      </div>

      <FeedbackBanner error={error} />

      {taskView === 'list' ? (
        <div className="grid md:grid-cols-2 gap-4">
          <div className="surface-card p-5 animate-enter delay-1 space-y-3">
            <div className="flex items-center justify-between">
              <div className="text-xs font-semibold text-amber-700 dark:text-amber-400">
                Pending Quality Tester Upload ({pendingLots.length})
              </div>
              {(!user || user.role !== 'admin') && (
                <button
                  type="button"
                  onClick={() => navigate('/login')}
                  className="text-[11px] underline cursor-pointer"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  Admin/Verifier sign-in required to approve
                </button>
              )}
            </div>

            {pendingLots.length === 0 ? (
              <div className="subtle-box p-4 text-xs" style={{ color: 'var(--text-secondary)' }}>
                All submitted lots have been verified.
              </div>
            ) : (
              pendingLots.map((lot) => (
                <div key={lot.id} className="subtle-box p-4 space-y-2.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <div className="font-semibold">
                      {lot.id} — {lot.title}
                    </div>
                    <StatusBadge status={lot.status} />
                  </div>
                  <div style={{ color: 'var(--text-secondary)' }}>
                    Uploaded by: {lot.generator_company} · {lot.quantity_kg} {lot.unit} ·{' '}
                    {lot.ai_screening?.advisory_summary || lot.condition_notes}
                  </div>

                  {user?.role === 'admin' && (
                    <div className="space-y-2 pt-1">
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          aria-label={`Verified grade for ${lot.id}`}
                          value={gradeMap[lot.id] ?? `Grade A / ${lot.subtype || lot.category}`}
                          onChange={(e) => setGradeMap((p) => ({ ...p, [lot.id]: e.target.value }))}
                          placeholder="Verified Grade"
                          className="subtle-box px-2.5 py-1.5"
                        />
                        <input
                          aria-label={`Purity percentage for ${lot.id}`}
                          type="number"
                          min="0"
                          max="100"
                          step="0.1"
                          value={purityMap[lot.id] ?? '97.5'}
                          onChange={(e) => setPurityMap((p) => ({ ...p, [lot.id]: e.target.value }))}
                          placeholder="Purity %"
                          className="subtle-box px-2.5 py-1.5"
                        />
                      </div>
                      <input
                        aria-label={`Tester inspection notes for ${lot.id}`}
                        value={notesMap[lot.id] ?? 'Moisture & alloy check passed; cleared for marketplace.'}
                        onChange={(e) => setNotesMap((p) => ({ ...p, [lot.id]: e.target.value }))}
                        placeholder="Tester inspection notes"
                        className="w-full subtle-box px-2.5 py-1.5"
                      />
                      <div className="flex items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => void handleVerify(lot, true)}
                          className="px-3.5 py-1.5 rounded-lg text-white font-medium cursor-pointer"
                          style={{ background: 'var(--accent-green)' }}
                        >
                          Verify & Publish Spec Sheet
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleVerify(lot, false)}
                          className="px-3 py-1.5 rounded-lg bg-red-500/20 text-red-700 dark:text-red-400 font-medium cursor-pointer"
                        >
                          Reject
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>

          <div className="surface-card p-5 animate-enter delay-2 space-y-3">
            <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
              Verified & Released Lots ({verifiedLots.length})
            </div>
            {verifiedLots.map((lot) => (
              <div key={lot.id} className="subtle-box p-4 space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <div className="font-semibold">
                    {lot.id} — {lot.title}
                  </div>
                  <StatusBadge status={lot.status} />
                </div>
                <div style={{ color: 'var(--text-secondary)' }}>
                  Grade: {lot.verified_grade || 'Verified'} ({lot.purity_percent ?? 98}%) ·{' '}
                  {lot.tester_notes}
                </div>
                <button
                  type="button"
                  onClick={() => navigate(`/materials/${lot.id}`)}
                  className="inline-block px-2.5 py-1 rounded text-[11px] font-medium cursor-pointer"
                  style={{ background: 'var(--accent-mint)', color: '#16a34a' }}
                >
                  Open Spec Sheet →
                </button>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="surface-card p-4 animate-enter delay-1 space-y-2">
            <div className="text-xs font-semibold mb-2">1. Company A Uploads ({pendingLots.length})</div>
            {pendingLots.map((l) => (
              <div key={l.id} className="subtle-box p-3 text-xs">
                <div className="font-medium">{l.title}</div>
                <div style={{ color: 'var(--text-secondary)' }}>{l.quantity_kg} kg</div>
              </div>
            ))}
          </div>
          <div className="surface-card p-4 animate-enter delay-2 space-y-2">
            <div className="text-xs font-semibold mb-2">
              2. Verifier Approves ({lots.filter((l) => l.status === 'verified').length})
            </div>
            {lots
              .filter((l) => l.status === 'verified')
              .map((l) => (
                <div key={l.id} className="subtle-box p-3 text-xs">
                  <div className="font-medium">{l.title}</div>
                  <div style={{ color: 'var(--text-secondary)' }}>{l.verified_grade}</div>
                </div>
              ))}
          </div>
          <div className="surface-card p-4 animate-enter delay-3 space-y-2">
            <div className="text-xs font-semibold mb-2">
              3. Reserved / Claimed ({lots.filter((l) => l.status === 'reserved' || l.status === 'claimed').length})
            </div>
            {lots
              .filter((l) => l.status === 'reserved' || l.status === 'claimed')
              .map((l) => (
                <div key={l.id} className="subtle-box p-3 text-xs">
                  <div className="font-medium">{l.title}</div>
                  <div style={{ color: 'var(--text-secondary)' }}>{l.buyer_company || 'Buyer Assigned'}</div>
                </div>
              ))}
          </div>
        </div>
      )}
    </main>
  );
}
