import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import FeedbackBanner from '../components/FeedbackBanner';
import StatusBadge from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';
import type { ScrapLot } from '../types';

export default function AiScreeningPage() {
  const { user } = useAuth();
  const navigate = useNavigate();

  const [lots, setLots] = useState<ScrapLot[]>([]);
  const [selectedId, setSelectedId] = useState<string>('');
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [manualMode, setManualMode] = useState(false);

  const [manualCategories, setManualCategories] = useState('Non-Ferrous Metal / Aluminium Alloy');
  const [manualChars, setManualChars] = useState('Clean machined offcuts, dry storage');
  const [manualMissing, setManualMissing] = useState('Spectrometer alloy confirmation');
  const [manualHazards, setManualHazards] = useState('');
  const [manualSummary, setManualSummary] = useState('Manual classification fallback submitted for verifier review.');

  const load = async () => {
    try {
      const res =
        user?.role === 'generator' ? await api.listMyLots() : await api.listLots();
      setLots(res.lots);
      if (res.lots.length > 0 && !selectedId) {
        setSelectedId(res.lots[0].id);
      }
    } catch {
      // Handled gracefully
    }
  };

  useEffect(() => {
    void load();
  }, [user]);

  const selectedLot = lots.find((l) => l.id === selectedId) || null;

  const handleRunGemini = async () => {
    if (!selectedLot) return;
    setRunning(true);
    setError(null);
    try {
      const res = await api.runAiScreen(selectedLot.id);
      setLots((prev) => prev.map((l) => (l.id === res.lot.id ? res.lot : l)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'AI screening failed');
    } finally {
      setRunning(false);
    }
  };

  const handleManualSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedLot) return;
    setRunning(true);
    setError(null);
    try {
      const res = await api.runManualScreen(selectedLot.id, {
        suggested_categories: manualCategories.split(',').map((s) => s.trim()).filter(Boolean),
        visible_characteristics: manualChars.split(',').map((s) => s.trim()).filter(Boolean),
        missing_specifications: manualMissing.split(',').map((s) => s.trim()).filter(Boolean),
        uncertainty_notes: 'Entered via manual classification fallback; human QA verifier approval required.',
        hazard_or_residue_flags: manualHazards ? manualHazards.split(',').map((s) => s.trim()).filter(Boolean) : [],
        advisory_summary: manualSummary,
      });
      setLots((prev) => prev.map((l) => (l.id === res.lot.id ? res.lot : l)));
      setManualMode(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Manual classification failed');
    } finally {
      setRunning(false);
    }
  };

  return (
    <main className="px-6 md:px-8 pb-10 space-y-5">
      <div className="surface-card p-5 animate-enter flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">Gemini Vision Material Screening (Advisory Only)</h2>
          <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
            AI suggestions identify visible characteristics, missing specifications, and hazard cues. Human QA verification is mandatory before marketplace release.
          </p>
        </div>
        {(!user || (user.role !== 'generator' && user.role !== 'admin')) && (
          <button
            type="button"
            onClick={() => navigate('/login')}
            className="px-3.5 py-2 rounded-xl text-xs font-semibold text-white cursor-pointer"
            style={{ background: 'var(--accent-green)' }}
          >
            Sign in as Generator/Admin to Run
          </button>
        )}
      </div>

      <FeedbackBanner error={error} />

      <div className="grid lg:grid-cols-12 gap-4">
        <div className="lg:col-span-4 surface-card p-4 space-y-2">
          <div className="text-xs font-semibold mb-2">Select Scrap Listing</div>
          {lots.map((lot) => (
            <button
              key={lot.id}
              type="button"
              onClick={() => setSelectedId(lot.id)}
              className={`w-full subtle-box p-3 text-left text-xs cursor-pointer ${
                selectedId === lot.id ? 'border-emerald-500/60' : ''
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold truncate">{lot.title}</span>
                <StatusBadge status={lot.status} />
              </div>
              <div className="text-[11px] mt-1" style={{ color: 'var(--text-secondary)' }}>
                {lot.id} · {lot.quantity_kg} {lot.unit} · AI: {lot.ai_status}
              </div>
            </button>
          ))}
        </div>

        <div className="lg:col-span-8 surface-card p-6 space-y-4">
          {!selectedLot ? (
            <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
              Select a material listing to inspect or run AI screening.
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-base font-semibold">{selectedLot.title}</h3>
                  <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                    {selectedLot.category} / {selectedLot.subtype} · {selectedLot.images.length} photo(s) attached
                  </div>
                </div>
                {user && (user.role === 'generator' || user.role === 'admin') && (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={running}
                      onClick={() => void handleRunGemini()}
                      className="px-4 py-2 rounded-xl text-xs font-semibold text-white cursor-pointer disabled:opacity-60"
                      style={{ background: 'var(--accent-green)' }}
                    >
                      {running ? 'Running Gemini Vision...' : 'Run Gemini AI Screening'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setManualMode((v) => !v)}
                      className="px-3.5 py-2 rounded-xl subtle-box text-xs font-medium cursor-pointer"
                    >
                      Manual Fallback
                    </button>
                  </div>
                )}
              </div>

              {manualMode && (
                <form onSubmit={handleManualSubmit} className="subtle-box p-4 space-y-3 text-xs">
                  <div className="font-semibold">Manual Classification Fallback</div>
                  <div className="grid sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="manual-categories" className="block mb-1" style={{ color: 'var(--text-secondary)' }}>
                        Suggested Categories (comma-separated)
                      </label>
                      <input
                        id="manual-categories"
                        value={manualCategories}
                        onChange={(e) => setManualCategories(e.target.value)}
                        className="w-full subtle-box px-3 py-2"
                      />
                    </div>
                    <div>
                      <label htmlFor="manual-chars" className="block mb-1" style={{ color: 'var(--text-secondary)' }}>
                        Visible Characteristics
                      </label>
                      <input
                        id="manual-chars"
                        value={manualChars}
                        onChange={(e) => setManualChars(e.target.value)}
                        className="w-full subtle-box px-3 py-2"
                      />
                    </div>
                  </div>
                  <div className="grid sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="manual-missing" className="block mb-1" style={{ color: 'var(--text-secondary)' }}>
                        Missing Specifications
                      </label>
                      <input
                        id="manual-missing"
                        value={manualMissing}
                        onChange={(e) => setManualMissing(e.target.value)}
                        className="w-full subtle-box px-3 py-2"
                      />
                    </div>
                    <div>
                      <label htmlFor="manual-hazards" className="block mb-1" style={{ color: 'var(--text-secondary)' }}>
                        Hazard / Residue Flags
                      </label>
                      <input
                        id="manual-hazards"
                        value={manualHazards}
                        onChange={(e) => setManualHazards(e.target.value)}
                        placeholder="Optional hazard notes"
                        className="w-full subtle-box px-3 py-2"
                      />
                    </div>
                  </div>
                  <div>
                    <label htmlFor="manual-summary" className="block mb-1" style={{ color: 'var(--text-secondary)' }}>
                      Advisory Summary
                    </label>
                    <input
                      id="manual-summary"
                      value={manualSummary}
                      onChange={(e) => setManualSummary(e.target.value)}
                      className="w-full subtle-box px-3 py-2 focus:outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-xl text-white font-semibold cursor-pointer"
                    style={{ background: 'var(--accent-green)' }}
                  >
                    Save Manual Advisory Classification
                  </button>
                </form>
              )}

              {selectedLot.ai_screening ? (
                <div className="space-y-3 text-xs">
                  <div className="subtle-box p-4 space-y-2">
                    <div className="flex items-center justify-between flex-wrap gap-2">
                      <span className="font-semibold">
                        Structured Screening JSON ({selectedLot.ai_screening.source})
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-400 text-[11px] font-medium">
                        Advisory Only — Not Material Certification
                      </span>
                    </div>
                    <p>{selectedLot.ai_screening.advisory_summary}</p>
                    <div>
                      <strong>Suggested Categories:</strong>{' '}
                      {selectedLot.ai_screening.suggested_categories.join(', ')}
                    </div>
                    <div>
                      <strong>Visible Characteristics:</strong>{' '}
                      {selectedLot.ai_screening.visible_characteristics.join(' · ') || 'None'}
                    </div>
                    <div>
                      <strong>Missing Specifications:</strong>{' '}
                      {selectedLot.ai_screening.missing_specifications.join(' · ') || 'None'}
                    </div>
                    <div>
                      <strong>Uncertainty Notes:</strong> {selectedLot.ai_screening.uncertainty_notes}
                    </div>
                    {selectedLot.ai_screening.hazard_or_residue_flags.length > 0 && (
                      <div className="text-amber-700 dark:text-amber-400">
                        <strong>Hazard / Residue Flags:</strong>{' '}
                        {selectedLot.ai_screening.hazard_or_residue_flags.join(' · ')}
                      </div>
                    )}
                  </div>

                  <pre className="subtle-box p-3 text-[11px] overflow-x-auto">
                    {JSON.stringify(selectedLot.ai_screening, null, 2)}
                  </pre>
                </div>
              ) : (
                <div className="subtle-box p-4 text-xs" style={{ color: 'var(--text-secondary)' }}>
                  No AI screening saved for this lot yet. Click "Run Gemini AI Screening" or use Manual Fallback.
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </main>
  );
}
