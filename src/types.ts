export type UserRole = 'generator' | 'buyer' | 'collector' | 'admin';

export type LotStatus =
  | 'draft'
  | 'pending_verification'
  | 'verified'
  | 'rejected'
  | 'reserved'
  | 'claimed';

export interface Organization {
  id: string;
  name: string;
  role_type: UserRole;
  industry_sector: string;
  cluster_location: string;
  region: string;
  registration_no: string;
  verified_org: boolean;
  created_at: string;
}

export interface User {
  id: string;
  email: string;
  full_name: string;
  role: UserRole;
  org_id: string | null;
  org_name?: string | null;
  org_region?: string | null;
  created_at: string;
}

export interface AIScreeningResult {
  suggested_categories: string[];
  visible_characteristics: string[];
  missing_specifications: string[];
  uncertainty_notes: string;
  hazard_or_residue_flags: string[];
  advisory_summary: string;
  is_advisory_only: boolean;
  source: 'gemini-vision' | 'manual-fallback';
  model?: string;
  screened_at?: string;
}

export interface ScrapLot {
  id: string;
  generator_user_id: string;
  org_id: string | null;
  generator_company: string;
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
  status: LotStatus;
  ai_screening: AIScreeningResult | null;
  ai_status: string;
  tester_name: string | null;
  verified_grade: string | null;
  purity_percent: number | null;
  tester_notes: string | null;
  verified_at: string | null;
  buyer_company: string | null;
  claimed_at: string | null;
  estimated_value_inr: number;
  restricted_flag: boolean;
  created_at: string;
  updated_at: string;
}

export interface BuyerRequirement {
  id: string;
  buyer_user_id: string;
  buyer_org_name: string;
  material_category: string;
  subtype: string;
  required_specs: string;
  min_quantity_kg: number;
  max_quantity_kg: number;
  preferred_region: string;
  max_distance_band: string;
  required_availability: string;
  exclude_hazards: boolean;
  created_at: string;
}

export interface MatchBreakdown {
  category_fit: number;
  specification_fit: number;
  quantity_fit: number;
  distance_band: number;
  availability: number;
}

export interface MatchResult {
  lot: ScrapLot;
  requirement_id: string;
  score: number;
  excluded: boolean;
  exclusion_reason: string | null;
  breakdown: MatchBreakdown;
  compatibility_reasons: string[];
  quantity_suitability: string;
  spec_compatibility: string;
  availability_note: string;
  missing_information: string[];
}

export interface Offer {
  id: string;
  lot_id: string;
  lot_title?: string;
  buyer_user_id: string;
  buyer_company: string;
  requested_quantity_kg: number;
  proposed_price_basis: string;
  terms: string;
  acceptance_criteria: string;
  status: 'pending' | 'accepted' | 'rejected' | 'changes_requested';
  generator_response_note: string | null;
  created_at: string;
  updated_at: string;
}

export interface Transaction {
  id: string;
  lot_id: string;
  lot_title?: string;
  offer_id: string;
  generator_user_id: string;
  buyer_user_id: string;
  collector_user_id: string | null;
  generator_company: string;
  buyer_company: string;
  collector_company: string | null;
  agreed_quantity_kg: number;
  actual_collected_kg: number | null;
  received_quantity_kg: number | null;
  accepted_quantity_kg: number | null;
  status:
    | 'offer_accepted'
    | 'collector_assigned'
    | 'picked_up'
    | 'in_transit'
    | 'delivered'
    | 'disputed'
    | 'receipt_confirmed'
    | 'reuse_submitted'
    | 'reuse_verified';
  pickup_evidence: string[];
  reuse_evidence: string[];
  pickup_notes: string | null;
  discrepancy_note: string | null;
  reuse_summary: string | null;
  reuse_reviewer_notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface CustodyEvent {
  id: number;
  lot_id: string;
  transaction_id: string | null;
  event_type: string;
  actor_id: string;
  actor_role: string;
  actor_name: string;
  quantity_kg: number | null;
  evidence_ref: string | null;
  summary: string;
  created_at: string;
}

export interface Dispute {
  id: string;
  transaction_id: string;
  lot_id: string;
  raised_by_user_id: string;
  raised_by_role: string;
  expected_kg: number;
  actual_kg: number;
  reason: string;
  status: 'open' | 'resolved';
  resolution_notes: string | null;
  created_at: string;
}

export interface DetailRequest {
  id: string;
  lot_id: string;
  buyer_user_id: string;
  buyer_company: string;
  message: string;
  response: string | null;
  status: 'open' | 'answered';
  created_at: string;
}

export interface ImpactMetrics {
  total_listed_kg: number;
  reserved_kg: number;
  collected_kg: number;
  received_kg: number;
  accepted_kg: number;
  verified_reuse_kg: number;
  estimated_diversion_kg: number;
  pending_verification_kg: number;
  claimed_lots_count: number;
  bridge_value_inr: number;
  conversion_note: string;
}

export interface ChecklistItem {
  id: number;
  title: string;
  meta: string;
  done: boolean;
}
