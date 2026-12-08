import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import FeedbackBanner from './FeedbackBanner';

interface NewListingModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCreated?: () => void;
}

export default function NewListingModal({ isOpen, onClose, onCreated }: NewListingModalProps) {
  const { user } = useAuth();
  const navigate = useNavigate();

  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('Metal');
  const [qty, setQty] = useState('250');
  const [condition, setCondition] = useState('Sorted at yard, dry');
  const [location, setLocation] = useState('Chakan MIDC, Pune');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!user || (user.role !== 'generator' && user.role !== 'admin')) {
      onClose();
      navigate('/login');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const created = await api.createLot({
        title: title.trim() || 'Industrial Scrap Lot',
        category,
        subtype: category === 'Metal' ? 'Mixed Alloy Offcuts' : 'Industrial Grade',
        source_process: 'Industrial manufacturing line',
        quantity_kg: Number(qty) || 250,
        unit: 'kg',
        condition_notes: condition.trim() || 'Sorted at yard, dry',
        description: `Quick-uploaded industrial ${category.toLowerCase()} scrap lot.`,
        approx_location: location.trim() || 'Pune MIDC',
        region: 'Pune',
        availability_status: 'Immediate',
        handling_requirements: 'Standard forklift & dry pallet',
        images: [],
        estimated_value_inr: (Number(qty) || 250) * 150,
        restricted_flag: false,
        submit_for_verification: true,
      });
      await api.runAiScreen(created.lot.id);
      setTitle('');
      setQty('250');
      onClose();
      onCreated?.();
      navigate(`/materials/${created.lot.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create scrap lot');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="quick-upload-modal-title"
      className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 z-50"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="surface-card max-w-md w-full p-6 space-y-4 animate-enter">
        <div className="flex items-center justify-between">
          <h3 id="quick-upload-modal-title" className="font-semibold text-base">
            Upload Scrap Lot (Releasing Company)
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close upload modal"
            className="text-xs opacity-70 hover:opacity-100 cursor-pointer px-1.5 py-0.5 rounded"
          >
            ✕
          </button>
        </div>

        <FeedbackBanner error={error} />

        <form onSubmit={handleSubmit} className="space-y-3 text-xs">
          <div>
            <label htmlFor="modal-lot-title" className="block mb-1" style={{ color: 'var(--text-secondary)' }}>
              Scrap Type / Title
            </label>
            <input
              id="modal-lot-title"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="e.g., Copper Pipes & Aluminium Frames"
              className="w-full subtle-box px-3 py-2"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="modal-lot-category" className="block mb-1" style={{ color: 'var(--text-secondary)' }}>
                Category
              </label>
              <select
                id="modal-lot-category"
                value={category}
                onChange={(event) => setCategory(event.target.value)}
                className="w-full subtle-box px-3 py-2"
              >
                <option value="Metal">Metal</option>
                <option value="Plastic">Plastic</option>
                <option value="Packaging">Packaging</option>
                <option value="Textile">Textile</option>
              </select>
            </div>
            <div>
              <label htmlFor="modal-lot-qty" className="block mb-1" style={{ color: 'var(--text-secondary)' }}>
                Estimated Weight (kg)
              </label>
              <input
                id="modal-lot-qty"
                type="number"
                min="1"
                step="any"
                value={qty}
                onChange={(event) => setQty(event.target.value)}
                className="w-full subtle-box px-3 py-2"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="modal-lot-condition" className="block mb-1" style={{ color: 'var(--text-secondary)' }}>
                Condition
              </label>
              <input
                id="modal-lot-condition"
                value={condition}
                onChange={(event) => setCondition(event.target.value)}
                className="w-full subtle-box px-3 py-2"
              />
            </div>
            <div>
              <label htmlFor="modal-lot-location" className="block mb-1" style={{ color: 'var(--text-secondary)' }}>
                Approx. Location
              </label>
              <input
                id="modal-lot-location"
                value={location}
                onChange={(event) => setLocation(event.target.value)}
                className="w-full subtle-box px-3 py-2"
              />
            </div>
          </div>

          <div className="flex items-center gap-2 pt-1">
            <button
              type="submit"
              disabled={submitting}
              className="flex-1 py-2.5 rounded-xl text-white font-semibold cursor-pointer disabled:opacity-60"
              style={{ background: 'var(--accent-green)' }}
            >
              {submitting ? 'Submitting & Screening...' : 'Send to Quality Tester'}
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                navigate('/listings/new');
              }}
              className="px-3 py-2.5 rounded-xl subtle-box font-medium cursor-pointer"
            >
              Full Form
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
