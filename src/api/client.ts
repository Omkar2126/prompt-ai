import type {
  AIScreeningResult,
  BuyerRequirement,
  CustodyEvent,
  DetailRequest,
  Dispute,
  ImpactMetrics,
  MatchResult,
  Offer,
  Organization,
  ScrapLot,
  Transaction,
  User,
  UserRole,
} from '../types';

const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '');

const TOKEN_STORAGE_KEY = 'ecoloop_access_token';

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_STORAGE_KEY);
}

export function setStoredToken(token: string | null): void {
  if (token) {
    localStorage.setItem(TOKEN_STORAGE_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
  }
}

export function resolveMediaUrl(url: string): string {
  if (!url) return '';
  if (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('data:')) {
    return url;
  }
  return `${API_BASE}${url}`;
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(options.headers || {});
  if (!(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
  });

  if (!res.ok) {
    if (res.status === 401 && path !== '/api/auth/login') {
      setStoredToken(null);
    }
    let message =
      res.status === 404 && !API_BASE
        ? 'API endpoint returned 404. Deploy/start the FastAPI backend and set VITE_API_BASE_URL to its URL.'
        : `Request failed (${res.status})`;
    try {
      const errBody = await res.json();
      if (typeof errBody?.detail === 'string') {
        message = errBody.detail;
      } else if (Array.isArray(errBody?.detail)) {
        message = errBody.detail.map((d: { msg?: string }) => d.msg || 'Validation error').join(', ');
      }
    } catch {
      // Ignore JSON parse failure
    }
    throw new Error(message);
  }

  return res.json() as Promise<T>;
}

export const api = {
  // Auth & Org
  register(payload: { email: string; password: string; full_name: string; role: UserRole }) {
    return request<{ access_token: string; user: User }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  login(payload: { email: string; password: string }) {
    return request<{ access_token: string; user: User }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  me() {
    return request<{ user: User; organization: Organization | null }>('/api/auth/me');
  },
  onboardOrg(payload: {
    name: string;
    industry_sector: string;
    cluster_location: string;
    region: string;
    registration_no: string;
  }) {
    return request<{ user: User; organization: Organization }>('/api/organizations/onboard', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  // File Uploads
  uploadFiles(files: File[]) {
    const form = new FormData();
    files.forEach((f) => form.append('files', f));
    return request<{ urls: string[] }>('/api/uploads', {
      method: 'POST',
      body: form,
    });
  },

  // Dashboard & Impact
  getDashboard() {
    return request<{
      metrics: ImpactMetrics;
      pending_lots: ScrapLot[];
      recent_events: CustodyEvent[];
    }>('/api/dashboard');
  },
  getImpact() {
    return request<ImpactMetrics>('/api/impact');
  },

  // Lots & Marketplace
  listLots(params?: {
    status_filter?: string;
    category?: string;
    region?: string;
    condition?: string;
    min_qty?: number;
    q?: string;
    marketplace_only?: boolean;
  }) {
    const qs = new URLSearchParams();
    if (params) {
      Object.entries(params).forEach(([k, v]) => {
        if (v !== undefined && v !== '' && v !== null) {
          qs.set(k, String(v));
        }
      });
    }
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<{ lots: ScrapLot[] }>(`/api/lots${suffix}`);
  },
  listMyLots() {
    return request<{ lots: ScrapLot[] }>('/api/lots/mine');
  },
  getLotDetail(lotId: string) {
    return request<{ lot: ScrapLot; events: CustodyEvent[]; detail_requests: DetailRequest[] }>(
      `/api/lots/${lotId}`
    );
  },
  createLot(payload: {
    title: string;
    category: string;
    subtype: string;
    source_process: string;
    quantity_kg: number;
    unit: string;
    condition_notes: string;
    description: string;
    approx_location: string;
    region: string;
    availability_status: string;
    handling_requirements: string;
    images: string[];
    estimated_value_inr: number;
    restricted_flag: boolean;
    submit_for_verification: boolean;
  }) {
    return request<{ lot: ScrapLot }>('/api/lots', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  updateLot(lotId: string, payload: Partial<ScrapLot>) {
    return request<{ lot: ScrapLot }>(`/api/lots/${lotId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },
  submitLot(lotId: string) {
    return request<{ lot: ScrapLot }>(`/api/lots/${lotId}/submit`, {
      method: 'POST',
    });
  },

  // AI & Verification
  runAiScreen(lotId: string) {
    return request<{ lot: ScrapLot; screening: AIScreeningResult }>(`/api/lots/${lotId}/ai-screen`, {
      method: 'POST',
    });
  },
  runManualScreen(
    lotId: string,
    payload: {
      suggested_categories: string[];
      visible_characteristics: string[];
      missing_specifications: string[];
      uncertainty_notes: string;
      hazard_or_residue_flags: string[];
      advisory_summary: string;
    }
  ) {
    return request<{ lot: ScrapLot; screening: AIScreeningResult }>(`/api/lots/${lotId}/manual-screen`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  verifyLot(
    lotId: string,
    payload: {
      verified_grade: string;
      purity_percent: number;
      tester_notes: string;
      approve: boolean;
      restricted_flag?: boolean;
    }
  ) {
    return request<{ lot: ScrapLot }>(`/api/lots/${lotId}/verify`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  // Detail Requests
  requestDetails(lotId: string, message: string) {
    return request<{ detail_request: DetailRequest }>(`/api/lots/${lotId}/detail-requests`, {
      method: 'POST',
      body: JSON.stringify({ message }),
    });
  },
  respondDetailRequest(reqId: string, response: string) {
    return request<{ detail_request: DetailRequest }>(`/api/detail-requests/${reqId}/respond`, {
      method: 'POST',
      body: JSON.stringify({ response }),
    });
  },

  // Requirements & Matching
  listRequirements() {
    return request<{ requirements: BuyerRequirement[] }>('/api/requirements');
  },
  createRequirement(payload: {
    material_category: string;
    subtype: string;
    required_specs: string;
    min_quantity_kg: number;
    max_quantity_kg: number;
    preferred_region: string;
    max_distance_band: string;
    required_availability: string;
    exclude_hazards: boolean;
  }) {
    return request<{ requirement: BuyerRequirement }>('/api/requirements', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  evaluateMatching(requirementId: string) {
    return request<{ requirement: BuyerRequirement; matches: MatchResult[] }>(
      `/api/matching/${requirementId}`
    );
  },

  // Offers & Transactions
  listOffers() {
    return request<{ offers: Offer[] }>('/api/offers');
  },
  createOffer(payload: {
    lot_id: string;
    requested_quantity_kg: number;
    proposed_price_basis: string;
    terms: string;
    acceptance_criteria: string;
  }) {
    return request<{ offer: Offer }>('/api/offers', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  respondOffer(offerId: string, action: 'accept' | 'reject' | 'request_changes', note: string) {
    return request<{ offer: Offer; transaction: Transaction | null }>(`/api/offers/${offerId}/respond`, {
      method: 'POST',
      body: JSON.stringify({ action, note }),
    });
  },
  listTransactions() {
    return request<{ transactions: Transaction[] }>('/api/transactions');
  },
  acceptCollectorTask(txId: string) {
    return request<{ transaction: Transaction }>(`/api/transactions/${txId}/accept-task`, {
      method: 'POST',
    });
  },
  recordPickup(
    txId: string,
    payload: {
      actual_collected_kg: number;
      pickup_notes: string;
      pickup_evidence: string[];
      confirm_handover: boolean;
    }
  ) {
    return request<{ transaction: Transaction }>(`/api/transactions/${txId}/pickup`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  confirmReceipt(
    txId: string,
    payload: { received_quantity_kg: number; accepted_quantity_kg: number; discrepancy_note?: string }
  ) {
    return request<{ transaction: Transaction; dispute_created: boolean }>(
      `/api/transactions/${txId}/receipt`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  },
  submitReuseEvidence(txId: string, payload: { reuse_summary: string; reuse_evidence: string[] }) {
    return request<{ transaction: Transaction }>(`/api/transactions/${txId}/reuse-evidence`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  verifyReuseEvidence(txId: string, payload: { approve: boolean; reviewer_notes: string }) {
    return request<{ transaction: Transaction }>(`/api/transactions/${txId}/verify-reuse`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  // Disputes, Traceability & Admin
  listDisputes() {
    return request<{ disputes: Dispute[] }>('/api/disputes');
  },
  resolveDispute(disputeId: string, resolution_notes: string) {
    return request<{ dispute: Dispute }>(`/api/disputes/${disputeId}/resolve`, {
      method: 'POST',
      body: JSON.stringify({ resolution_notes }),
    });
  },
  listEvents(params?: { lot_id?: string; transaction_id?: string }) {
    const qs = new URLSearchParams();
    if (params?.lot_id) qs.set('lot_id', params.lot_id);
    if (params?.transaction_id) qs.set('transaction_id', params.transaction_id);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<{ events: CustodyEvent[] }>(`/api/events${suffix}`);
  },
  getAdminOverview() {
    return request<{ users: User[]; organizations: Organization[]; disputes: Dispute[] }>(
      '/api/admin/overview'
    );
  },
};
