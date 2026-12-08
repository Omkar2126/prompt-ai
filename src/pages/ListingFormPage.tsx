import { Upload } from 'lucide-react';
import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api, resolveMediaUrl } from '../api/client';
import AuthRequiredCard from '../components/AuthRequiredCard';
import FeedbackBanner from '../components/FeedbackBanner';
import { useAuth } from '../context/AuthContext';

export default function ListingFormPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const editId = searchParams.get('edit');

  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('Metal');
  const [subtype, setSubtype] = useState('Aluminium 6061 Offcuts');
  const [sourceProcess, setSourceProcess] = useState('CNC milling & fabrication');
  const [quantityKg, setQuantityKg] = useState('320');
  const [unit, setUnit] = useState('kg');
  const [conditionNotes, setConditionNotes] = useState('Dry, segregated in steel stillages');
  const [description, setDescription] = useState('');
  const [approxLocation, setApproxLocation] = useState('Chakan MIDC Phase II');
  const [region, setRegion] = useState('Pune');
  const [availabilityStatus, setAvailabilityStatus] = useState('Immediate');
  const [handlingRequirements, setHandlingRequirements] = useState('Forklift + dry covered pallet');
  const [estimatedValueInr, setEstimatedValueInr] = useState('58000');
  const [restrictedFlag, setRestrictedFlag] = useState(false);
  const [images, setImages] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!editId) return;
    api
      .getLotDetail(editId)
      .then(({ lot }) => {
        setTitle(lot.title);
        setCategory(lot.category);
        setSubtype(lot.subtype);
        setSourceProcess(lot.source_process);
        setQuantityKg(String(lot.quantity_kg));
        setUnit(lot.unit);
        setConditionNotes(lot.condition_notes);
        setDescription(lot.description);
        setApproxLocation(lot.approx_location);
        setRegion(lot.region);
        setAvailabilityStatus(lot.availability_status);
        setHandlingRequirements(lot.handling_requirements);
        setEstimatedValueInr(String(lot.estimated_value_inr));
        setRestrictedFlag(lot.restricted_flag);
        setImages(lot.images);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load listing'));
  }, [editId]);

  if (!user || (user.role !== 'generator' && user.role !== 'admin')) {
    return (
      <AuthRequiredCard
        title="Generator Authorization Required"
        message="Sign in as a Generator (Company A) or Admin to create or edit industrial waste listings."
        ctaLabel="Sign In as Generator"
      />
    );
  }

  const handleImageUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    setUploading(true);
    setError(null);
    try {
      const res = await api.uploadFiles(files);
      setImages((prev) => [...prev, ...res.urls]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Image upload failed');
    } finally {
      setUploading(false);
    }
  };

  const handleSave = async (submitForVerification: boolean) => {
    setSaving(true);
    setError(null);
    try {
      if (editId) {
        await api.updateLot(editId, {
          title,
          category,
          subtype,
          source_process: sourceProcess,
          quantity_kg: Number(quantityKg),
          unit,
          condition_notes: conditionNotes,
          description,
          approx_location: approxLocation,
          region,
          availability_status: availabilityStatus,
          handling_requirements: handlingRequirements,
          images,
          estimated_value_inr: Number(estimatedValueInr),
          restricted_flag: restrictedFlag,
        });
        if (submitForVerification) {
          await api.submitLot(editId);
          await api.runAiScreen(editId);
        }
        navigate(`/materials/${editId}`);
      } else {
        const res = await api.createLot({
          title,
          category,
          subtype,
          source_process: sourceProcess,
          quantity_kg: Number(quantityKg),
          unit,
          condition_notes: conditionNotes,
          description,
          approx_location: approxLocation,
          region,
          availability_status: availabilityStatus,
          handling_requirements: handlingRequirements,
          images,
          estimated_value_inr: Number(estimatedValueInr),
          restricted_flag: restrictedFlag,
          submit_for_verification: submitForVerification,
        });
        if (submitForVerification) {
          await api.runAiScreen(res.lot.id);
        }
        navigate(`/materials/${res.lot.id}`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save listing');
    } finally {
      setSaving(false);
    }
  };

  const onFormSubmit = (e: FormEvent) => {
    e.preventDefault();
    void handleSave(true);
  };

  return (
    <main className="px-6 md:px-8 pb-10">
      <div className="surface-card max-w-4xl p-6 animate-enter space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div>
            <h2 className="text-base font-semibold">
              {editId ? `Edit Waste Listing (${editId})` : 'Structured Industrial By-Product Listing'}
            </h2>
            <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
              Submitting triggers Gemini Vision advisory screening and queues the lot for human QA verification.
            </p>
          </div>
        </div>

        <FeedbackBanner error={error} />

        <form onSubmit={onFormSubmit} className="space-y-4 text-xs">
          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="lot-title" className="block mb-1" style={{ color: 'var(--text-secondary)' }}>
                Material Name *
              </label>
              <input
                id="lot-title"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Industrial Aluminium 6061 CNC Offcuts"
                className="w-full subtle-box px-3 py-2"
              />
            </div>
            <div>
              <label htmlFor="lot-process" className="block mb-1" style={{ color: 'var(--text-secondary)' }}>
                Source Industrial Process *
              </label>
              <input
                id="lot-process"
                required
                value={sourceProcess}
                onChange={(e) => setSourceProcess(e.target.value)}
                className="w-full subtle-box px-3 py-2"
              />
            </div>
          </div>

          <div className="grid sm:grid-cols-4 gap-3">
            <div>
              <label htmlFor="lot-category" className="block mb-1" style={{ color: 'var(--text-secondary)' }}>
                Category *
              </label>
              <select
                id="lot-category"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full subtle-box px-3 py-2"
              >
                <option value="Metal">Metal</option>
                <option value="Plastic">Plastic</option>
                <option value="Packaging">Packaging</option>
                <option value="Textile">Textile</option>
                <option value="Chemical">Chemical / Solvent</option>
              </select>
            </div>
            <div>
              <label htmlFor="lot-subtype" className="block mb-1" style={{ color: 'var(--text-secondary)' }}>
                Subtype *
              </label>
              <input
                id="lot-subtype"
                required
                value={subtype}
                onChange={(e) => setSubtype(e.target.value)}
                className="w-full subtle-box px-3 py-2"
              />
            </div>
            <div>
              <label htmlFor="lot-qty" className="block mb-1" style={{ color: 'var(--text-secondary)' }}>
                Quantity *
              </label>
              <input
                id="lot-qty"
                type="number"
                min="1"
                step="any"
                required
                value={quantityKg}
                onChange={(e) => setQuantityKg(e.target.value)}
                className="w-full subtle-box px-3 py-2"
              />
            </div>
            <div>
              <label htmlFor="lot-unit" className="block mb-1" style={{ color: 'var(--text-secondary)' }}>
                Unit
              </label>
              <select
                id="lot-unit"
                value={unit}
                onChange={(e) => setUnit(e.target.value)}
                className="w-full subtle-box px-3 py-2"
              >
                <option value="kg">kg</option>
                <option value="MT">MT</option>
              </select>
            </div>
          </div>

          <div className="grid sm:grid-cols-3 gap-3">
            <div>
              <label htmlFor="lot-condition" className="block mb-1" style={{ color: 'var(--text-secondary)' }}>
                Material Condition *
              </label>
              <input
                id="lot-condition"
                required
                value={conditionNotes}
                onChange={(e) => setConditionNotes(e.target.value)}
                className="w-full subtle-box px-3 py-2"
              />
            </div>
            <div>
              <label htmlFor="lot-location" className="block mb-1" style={{ color: 'var(--text-secondary)' }}>
                Approx. Location *
              </label>
              <input
                id="lot-location"
                required
                value={approxLocation}
                onChange={(e) => setApproxLocation(e.target.value)}
                className="w-full subtle-box px-3 py-2"
              />
            </div>
            <div>
              <label htmlFor="lot-region" className="block mb-1" style={{ color: 'var(--text-secondary)' }}>
                Region Cluster *
              </label>
              <input
                id="lot-region"
                required
                value={region}
                onChange={(e) => setRegion(e.target.value)}
                className="w-full subtle-box px-3 py-2"
              />
            </div>
          </div>

          <div className="grid sm:grid-cols-3 gap-3">
            <div>
              <label htmlFor="lot-availability" className="block mb-1" style={{ color: 'var(--text-secondary)' }}>
                Availability
              </label>
              <select
                id="lot-availability"
                value={availabilityStatus}
                onChange={(e) => setAvailabilityStatus(e.target.value)}
                className="w-full subtle-box px-3 py-2"
              >
                <option value="Immediate">Immediate</option>
                <option value="Within 48 hours">Within 48 hours</option>
                <option value="Weekly recurring">Weekly recurring</option>
              </select>
            </div>
            <div>
              <label htmlFor="lot-handling" className="block mb-1" style={{ color: 'var(--text-secondary)' }}>
                Handling Requirements
              </label>
              <input
                id="lot-handling"
                value={handlingRequirements}
                onChange={(e) => setHandlingRequirements(e.target.value)}
                className="w-full subtle-box px-3 py-2"
              />
            </div>
            <div>
              <label htmlFor="lot-value" className="block mb-1" style={{ color: 'var(--text-secondary)' }}>
                Estimated Value (INR)
              </label>
              <input
                id="lot-value"
                type="number"
                min="0"
                value={estimatedValueInr}
                onChange={(e) => setEstimatedValueInr(e.target.value)}
                className="w-full subtle-box px-3 py-2"
              />
            </div>
          </div>

          <div>
            <label htmlFor="lot-description" className="block mb-1" style={{ color: 'var(--text-secondary)' }}>
              Detailed Description & Evidence Notes
            </label>
            <textarea
              id="lot-description"
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Describe alloy series, moisture/oil bounds, packaging format, and storage..."
              className="w-full subtle-box px-3 py-2"
            />
          </div>

          <div className="subtle-box p-4 space-y-2">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div>
                <div className="font-semibold">Material Photographs & Supporting Evidence</div>
                <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                  Uploaded images are sent to Gemini Vision for advisory screening (JPG/PNG/WEBP/PDF, max 5 MB).
                </div>
              </div>
              <label
                className="px-3 py-1.5 rounded-lg text-white font-medium inline-flex items-center gap-1.5 cursor-pointer"
                style={{ background: 'var(--accent-green)' }}
              >
                <Upload className="w-3.5 h-3.5" />
                {uploading ? 'Uploading...' : 'Upload Photos'}
                <input
                  type="file"
                  multiple
                  accept="image/*,.pdf"
                  onChange={handleImageUpload}
                  className="hidden"
                />
              </label>
            </div>

            {images.length > 0 && (
              <div className="flex flex-wrap gap-2 pt-2">
                {images.map((url) => (
                  <div key={url} className="relative subtle-box p-1.5">
                    <img
                      src={resolveMediaUrl(url)}
                      alt="Material upload"
                      className="w-20 h-20 object-cover rounded-lg"
                    />
                    <button
                      type="button"
                      aria-label="Remove uploaded image"
                      onClick={() => setImages((prev) => prev.filter((u) => u !== url))}
                      className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-red-500 text-white text-[10px] cursor-pointer"
                    >
                      ✕
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={restrictedFlag}
              onChange={(e) => setRestrictedFlag(e.target.checked)}
            />
            <span>Flag as restricted / hazardous stream (excluded from open marketplace matching)</span>
          </label>

          <div className="flex flex-wrap gap-2.5 pt-2">
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave(false)}
              className="px-4 py-2.5 rounded-xl subtle-box font-semibold cursor-pointer"
            >
              Save as Draft
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2.5 rounded-xl text-white font-semibold cursor-pointer disabled:opacity-60"
              style={{ background: 'var(--accent-green)' }}
            >
              {saving ? 'Submitting & Running AI...' : 'Submit for AI Screening & QA Verification'}
            </button>
          </div>
        </form>
      </div>
    </main>
  );
}
