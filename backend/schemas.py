from typing import List, Optional

from pydantic import BaseModel, Field, field_validator


class RegisterRequest(BaseModel):
    email: str = Field(..., min_length=5, max_length=120)
    password: str = Field(..., min_length=8, max_length=128)
    full_name: str = Field(..., min_length=2, max_length=100)
    # Prevent privilege escalation via self-registration; admin accounts are provisioned only.
    role: str = Field(..., pattern="^(generator|buyer|collector)$")

    @field_validator("password")
    @classmethod
    def validate_password_complexity(cls, v: str) -> str:
        if not any(c.isalpha() for c in v) or not any(c.isdigit() for c in v):
            raise ValueError("Password must include at least one letter and one number")
        return v


class LoginRequest(BaseModel):
    email: str = Field(..., min_length=3, max_length=120)
    password: str = Field(..., min_length=1, max_length=128)


class OnboardOrgRequest(BaseModel):
    name: str = Field(..., min_length=2, max_length=140)
    industry_sector: str = Field(..., min_length=2, max_length=120)
    cluster_location: str = Field(..., min_length=2, max_length=140)
    region: str = Field(..., min_length=2, max_length=80)
    registration_no: str = Field(..., min_length=2, max_length=60)


class CreateLotRequest(BaseModel):
    title: str = Field(..., min_length=2, max_length=160)
    category: str = Field(..., min_length=2, max_length=60)
    subtype: str = Field(default="", max_length=80)
    source_process: str = Field(default="", max_length=160)
    quantity_kg: float = Field(..., gt=0, le=10_000_000)
    unit: str = Field(default="kg", max_length=16)
    condition_notes: str = Field(..., min_length=2, max_length=300)
    description: str = Field(default="", max_length=2000)
    approx_location: str = Field(..., min_length=2, max_length=160)
    region: str = Field(default="Pune", max_length=80)
    availability_status: str = Field(default="Immediate", max_length=60)
    handling_requirements: str = Field(default="Standard forklift & dry pallet", max_length=300)
    images: List[str] = Field(default_factory=list, max_length=10)
    estimated_value_inr: float = Field(default=25000.0, ge=0, le=1_000_000_000)
    restricted_flag: bool = Field(default=False)
    submit_for_verification: bool = Field(default=True)


class UpdateLotRequest(BaseModel):
    title: Optional[str] = Field(default=None, min_length=2, max_length=160)
    category: Optional[str] = Field(default=None, min_length=2, max_length=60)
    subtype: Optional[str] = Field(default=None, max_length=80)
    source_process: Optional[str] = Field(default=None, max_length=160)
    quantity_kg: Optional[float] = Field(default=None, gt=0, le=10_000_000)
    unit: Optional[str] = Field(default=None, max_length=16)
    condition_notes: Optional[str] = Field(default=None, min_length=2, max_length=300)
    description: Optional[str] = Field(default=None, max_length=2000)
    approx_location: Optional[str] = Field(default=None, min_length=2, max_length=160)
    region: Optional[str] = Field(default=None, max_length=80)
    availability_status: Optional[str] = Field(default=None, max_length=60)
    handling_requirements: Optional[str] = Field(default=None, max_length=300)
    images: Optional[List[str]] = Field(default=None, max_length=10)
    estimated_value_inr: Optional[float] = Field(default=None, ge=0, le=1_000_000_000)
    restricted_flag: Optional[bool] = None


class ManualScreenRequest(BaseModel):
    suggested_categories: List[str] = Field(..., min_length=1, max_length=10)
    visible_characteristics: List[str] = Field(..., max_length=20)
    missing_specifications: List[str] = Field(..., max_length=20)
    uncertainty_notes: str = Field(..., min_length=2, max_length=500)
    hazard_or_residue_flags: List[str] = Field(default_factory=list, max_length=10)
    advisory_summary: str = Field(..., min_length=2, max_length=500)


class VerifyLotRequest(BaseModel):
    verified_grade: str = Field(..., min_length=1, max_length=100)
    purity_percent: float = Field(..., ge=0, le=100)
    tester_notes: str = Field(..., min_length=2, max_length=1000)
    approve: bool = Field(default=True)
    restricted_flag: bool = Field(default=False)


class RequirementRequest(BaseModel):
    material_category: str = Field(..., min_length=2, max_length=60)
    subtype: str = Field(default="", max_length=80)
    required_specs: str = Field(default="", max_length=500)
    min_quantity_kg: float = Field(default=50, ge=0, le=10_000_000)
    max_quantity_kg: float = Field(default=1000, gt=0, le=10_000_000)
    preferred_region: str = Field(default="Pune", max_length=80)
    max_distance_band: str = Field(default="regional", max_length=40)
    required_availability: str = Field(default="Immediate", max_length=60)
    exclude_hazards: bool = Field(default=True)


class OfferRequest(BaseModel):
    lot_id: str = Field(..., min_length=2, max_length=60)
    requested_quantity_kg: float = Field(..., gt=0, le=10_000_000)
    proposed_price_basis: str = Field(..., min_length=2, max_length=160)
    terms: str = Field(..., min_length=2, max_length=500)
    acceptance_criteria: str = Field(..., min_length=2, max_length=500)


class OfferResponseRequest(BaseModel):
    action: str = Field(..., pattern="^(accept|reject|request_changes)$")
    note: str = Field(default="", max_length=500)


class PickupRecordRequest(BaseModel):
    actual_collected_kg: float = Field(..., gt=0, le=10_000_000)
    pickup_notes: str = Field(..., min_length=2, max_length=500)
    pickup_evidence: List[str] = Field(default_factory=list, max_length=10)
    confirm_handover: bool = Field(default=True)


class ReceiptConfirmRequest(BaseModel):
    received_quantity_kg: float = Field(..., gt=0, le=10_000_000)
    accepted_quantity_kg: float = Field(..., ge=0, le=10_000_000)
    discrepancy_note: Optional[str] = Field(default=None, max_length=500)


class ReuseEvidenceRequest(BaseModel):
    reuse_summary: str = Field(..., min_length=4, max_length=1000)
    reuse_evidence: List[str] = Field(default_factory=list, max_length=10)


class VerifyReuseRequest(BaseModel):
    approve: bool = Field(default=True)
    reviewer_notes: str = Field(..., min_length=2, max_length=1000)


class ResolveDisputeRequest(BaseModel):
    resolution_notes: str = Field(..., min_length=2, max_length=1000)


class DetailRequestPayload(BaseModel):
    message: str = Field(..., min_length=3, max_length=600)


class DetailResponsePayload(BaseModel):
    response: str = Field(..., min_length=2, max_length=1000)
