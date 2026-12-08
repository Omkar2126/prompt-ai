# ECO LOOP CHAIN

**Tagline:** *Turn Industrial Waste Into Reusable Value.*

> *"Make every industrial material discoverable, every handover traceable, and every reuse claim evidence-aware."*

---

## 1. Selected Vertical
**Industrial / Business Environment** — specifically B2B industrial by-product and scrap recovery across manufacturing clusters (CNC machining, metal stamping, electrical fabrication, and polymer extrusion) where specification trust, weighment accountability, and verified reuse claims are essential.

## 2. Problem Statement
Industrial scrap and reusable by-products (metal offcuts, copper wire, steel punchings, HDPE trim, packaging waste) frequently suffer from:
1. Fragmented visibility of available materials across industrial clusters.
2. Inconsistent material descriptions and missing alloy/purity specifications.
3. Difficulty evaluating mixed or partial lots against manufacturer tolerances.
4. Poor traceability during third-party collection and gate handover.
5. Lack of dispute-safe weighment logs between generator, collector, and buyer.
6. Unverified environmental impact claims lacking reuse evidence.

## 3. Proposed Solution
**ECO LOOP CHAIN** is a full-stack B2B industrial by-product discovery, matching, and recovery coordination platform connecting four verified roles—**Generators**, **Manufacturers / Buyers**, **Collectors / Recovery Partners**, and **Admins / Quality Verifiers**—through an advisory AI screening pipeline, human QA verification gate, explainable weighted matching engine, and append-only chain-of-custody ledger.

## 4. Target Users
1. **Generator (Releasing Industry):** Publishes structured material lots, uploads evidence photos, responds to buyer detail requests, and accepts/rejects offers.
2. **Manufacturer / Buyer:** Submits material requirements, inspects explainable match scores, submits commercial offers, confirms delivery receipts, and uploads reuse evidence.
3. **Collector / Recovery Partner:** Views assigned pickup tasks, uploads pickup weighment evidence, records actual collected weight, and confirms handover.
4. **Admin / Verifier:** Reviews AI advisory screening, verifies material specs & purity before marketplace release, resolves quantity discrepancy disputes, and verifies buyer reuse evidence.

## 5. Core Features
- **Structured Industrial Waste Listing:** Draft saving, editing, submission for verification, image/evidence upload, handling requirements, and restricted material flagging.
- **AI Material Screening (Advisory Only) + Manual Fallback:** Server-side Google Gemini Vision integration generating structured JSON (suggested categories, visible characteristics, missing specs, uncertainty notes, hazard flags) with deterministic/manual classification fallback—never treated as certification.
- **Quality Verification Gate:** Only human-verified, non-restricted listings appear in the public marketplace.
- **Explainable Weighted Matching Engine:** Deterministic compatibility scoring (`35%` category fit, `25%` specification fit, `15%` quantity fit, `15%` distance band, `10%` availability) with hard exclusions and missing-info flags.
- **Searchable Industrial Marketplace:** Filter by material name, category, quantity, condition, and region; request additional details from generators.
- **Offers, Transactions & Collector Custody:** Full offer negotiation, transaction lifecycle, collector pickup & actual weight recording, and buyer receipt confirmation with automatic discrepancy dispute creation.
- **Append-Only Traceability Timeline:** Immutable event feed logging actor, role, timestamp, quantity, event type, and evidence reference.
- **Evidence-Aware Environmental Impact Dashboard:** Strictly separates **Estimated Diversion** from **Verified Reuse**, reporting only database-backed mass-balance quantities without inventing carbon savings.

## 6. Application Architecture
- **Frontend SPA (`src/`):** React 19 + TypeScript + Vite + Tailwind CSS v4 + React Router + Lucide React, preserving an emerald-rail glassmorphic B2B SaaS interface with light/dark theme support.
- **Backend API (`main.py`, `backend/`, `api/index.py`):** FastAPI + Supabase PostgreSQL (`DATABASE_URL`, with automatic local SQLite fallback) with PBKDF2 password hashing, HMAC-SHA256 bearer authentication, strict role-based dependencies, Vercel Python Serverless Function entrypoint (`api/index.py`), Supabase Storage / local evidence upload, and a server-side Gemini Vision proxy (`backend/ai_screening.py`).

## 7. Technology Stack
- **Frontend:** React 19, TypeScript, Vite 6, Tailwind CSS v4, React Router DOM, Lucide React
- **Backend:** Python 3, FastAPI, Uvicorn, Pydantic, Vercel Python Serverless (`api/index.py`)
- **Database & Storage:** Supabase PostgreSQL (`psycopg2-binary`, with SQLite fallback for local dev) + Supabase Storage (optional)
- **AI Integration:** Google Gemini API (`gemini-2.0-flash`) with multimodal image understanding + manual fallback

## 8. AI Implementation
Implemented in `backend/ai_screening.py`:
- Reads `GEMINI_API_KEY` exclusively from server-side environment variables (`.env`), never exposed in client code.
- Encodes uploaded listing images and material metadata, requesting strict JSON (`suggested_categories`, `visible_characteristics`, `missing_specifications`, `uncertainty_notes`, `hazard_or_residue_flags`, `advisory_summary`).
- Marks every response `is_advisory_only: true` and requires human verifier approval (`POST /api/lots/{id}/verify`) before marketplace publication.
- Falls back cleanly to deterministic/manual classification (`manual-fallback`) if Gemini is unreachable or rejects the request.

## 9. Matching Algorithm
Implemented in `backend/matching.py` (`evaluate_match`):
- **Hard Exclusions:** Restricted lots, hazard-flagged lots (when buyer sets `exclude_hazards`), non-verified/unavailable lots, incompatible categories, and `<25%` spec compatibility.
- **Weighted Score (0–100):**
  - Material / category & subtype fit: **35%**
  - Specification & purity fit: **25%**
  - Quantity range suitability: **15%**
  - Industrial cluster distance band: **15%**
  - Availability alignment: **10%**
- Returns per-factor breakdown, compatibility reasons, quantity suitability, spec compatibility, and missing information.

## 10. Database Structure
PostgreSQL (Supabase via `DATABASE_URL`) / SQLite relational schema (`backend/database.py` and [supabase_schema.sql](supabase_schema.sql)), auto-initialized on startup:
- `organizations` — onboarded industrial entities, sectors, cluster locations, regions.
- `users` — accounts with PBKDF2 password hashes, role (`generator`, `buyer`, `collector`, `admin`), and `org_id`.
- `scrap_lots` — structured material specs, uploaded image URLs, AI screening JSON, verifier grade/purity, status.
- `buyer_requirements` — target material specs, quantity bounds, region, distance band, hazard rules.
- `offers` — buyer proposals, quantity, price basis, terms, acceptance criteria, status.
- `transactions` — agreed vs collected vs received vs accepted quantities, pickup/reuse evidence, status.
- `disputes` — immutable discrepancy records created when received/accepted quantities differ from collected/agreed quantities.
- `detail_requests` — buyer questions and generator responses on listings.
- `custody_events` — append-only chain-of-custody audit trail.

## 11. Working Methodology (17-Step Demonstration Flow)
1. Register/Sign in as **Generator** (`generator@ecoloop.demo`) and onboard organization.
2. Create an industrial aluminium offcut listing and upload photographs.
3. Run Gemini Vision AI screening (or manual fallback) to inspect visible characteristics and missing specs.
4. Sign in as **Admin / Verifier** (`admin@ecoloop.demo`) and approve the listing with verified grade and purity.
5. Listing enters the **Verified Marketplace**.
6. Sign in as **Buyer** (`buyer@ecoloop.demo`), submit a material requirement, and view weighted **Matching Results**.
7. Submit a commercial **Offer** on the verified listing.
8. Switch to **Generator** and accept the offer (automatically creates a **Transaction** and assigns a **Collector**).
9. Sign in as **Collector** (`collector@ecoloop.demo`), accept the task, upload pickup evidence, record actual weight, and confirm handover.
10. Switch to **Buyer**, confirm receipt (any discrepancy automatically logs a formal dispute), and upload **Reuse Evidence**.
11. Switch to **Admin**, resolve any dispute and approve the reuse evidence.
12. Inspect the **Traceability Timeline** and **Environmental Impact Dashboard** reflecting Verified Reuse.

*(Demo password for all 4 seeded demo accounts: `EcoLoopDemo@2026`)*

## 12. Security Approach
- Password hashing via `hashlib.pbkdf2_hmac` (120,000 iterations + per-user random salt).
- Signed HS256 bearer tokens (`backend/auth.py`) validated on protected routes via FastAPI `Depends(require_roles(...))`.
- Strict role enforcement: only `admin` can verify listings, resolve disputes, or verify reuse; only `generator` (owning user) can edit drafts or accept/reject offers; only `collector` can record pickup/handover; only `buyer` can submit requirements, offers, receipts, and reuse evidence.
- `.env` credentials, database files, uploaded assets, `node_modules`, and `dist` are excluded via `.gitignore`.

## 13. Assumptions and Limitations
- **Database & Serverless Storage:** Supports Supabase PostgreSQL (`DATABASE_URL`) + Supabase Storage for persistent cloud deployment on Vercel, with automatic local SQLite (`ecoloop_chain.db`) and disk `/uploads` fallback when running locally without cloud credentials.
- **No Fabricated Carbon Factors:** Carbon emission savings (tCO₂e) are intentionally omitted until facility-specific life-cycle conversion factors are provided; only verified vs estimated mass balance (kg) is reported.
- **Advisory AI:** Gemini Vision output is strictly advisory and never replaces physical/spectrometer certification.

## 14. Local Setup Instructions

### Prerequisites
- Node.js 20+ and npm
- Python 3.11+

### Backend Setup
```powershell
pip install -r requirements.txt
copy .env.example .env
# Add DATABASE_URL (optional for Supabase) and GEMINI_API_KEY in .env
python -m uvicorn main:app --host 0.0.0.0 --port 8000 --reload
```

*(To pre-load tables & demo data in Supabase manually, run `supabase_schema.sql` in the Supabase SQL Editor.)*

### Frontend Setup
```powershell
npm install
npm run dev
```
Open `http://localhost:5173` (Vite proxies `/api` and `/uploads` to `http://localhost:8000`).

### Production Build Check
```powershell
npm run build
```

## 15. Deployment Link
- **Repository:** https://github.com/Omkar2126/prompt-ai (`main` branch)
- **Live Full-Stack Deployment (Vercel + Supabase):** https://ecoloop-dusky.vercel.app/
- **Vercel Environment Variables Required:** `DATABASE_URL` (Supabase Postgres Transaction Pooler URI), `ECOLOOP_JWT_SECRET`, and `GEMINI_API_KEY` (plus optional `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` for Storage). Leave `VITE_API_BASE_URL` empty so `/api/*` routes directly to `api/index.py`.
