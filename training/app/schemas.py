"""Pydantic models: the strict shape of everything the service reads and returns."""

from datetime import date
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, HttpUrl

Bureau = Literal["cibil", "experian", "equifax", "crif"]
AccountType = Literal[
    "credit_card",
    "secured_credit_card",
    "personal_loan",
    "home_loan",
    "auto_loan",
    "two_wheeler_loan",
    "gold_loan",
    "education_loan",
    "business_loan",
    "consumer_durable_loan",
    "loan_against_property",
    "overdraft",
    "other",
]
SECURED_TYPES: frozenset[str] = frozenset(
    {"secured_credit_card", "home_loan", "auto_loan", "two_wheeler_loan", "gold_loan", "loan_against_property"}
)


class DpdEntry(BaseModel):
    month: str = Field(pattern=r"^\d{4}-\d{2}$", description="YYYY-MM")
    # Raw bureau code: "0", "030", "STD", "SMA", "SUB", "DBT", "LSS", "XXX"
    value: str


class Account(BaseModel):
    lender: str
    type: AccountType
    ownership: str | None = None
    sanctioned: float | None = None
    credit_limit: float | None = None
    balance: float | None = None
    overdue: float | None = None
    emi: float | None = None
    rate: float | None = None
    tenure_months: int | None = None
    status: Literal["open", "closed"]
    written_off: bool = False
    settled: bool = False
    dpd_history: list[DpdEntry] = Field(default_factory=list)
    opened_on: date | None = None
    closed_on: date | None = None
    last_reported_on: date | None = None
    account_number_masked: str | None = None


class Enquiry(BaseModel):
    date: date
    lender: str
    purpose: str | None = None
    amount: float | None = None


class ExtractedReport(BaseModel):
    """Everything read from a report. PAN appears only masked."""

    bureau: Bureau | None = None
    source: Literal["direct", "aggregator"] | None = None
    report_date: date | None = None
    report_number: str | None = None
    name: str | None = None
    dob: date | None = None
    pan_masked: str | None = None
    mobile_masked: str | None = None
    addresses: list[str] = Field(default_factory=list)
    credit_score: int | None = None
    # "NH" / "NA" / "-1" style markers for thin files
    score_note: str | None = None
    accounts: list[Account] = Field(default_factory=list)
    enquiries: list[Enquiry] = Field(default_factory=list)


class Flag(BaseModel):
    code: str
    severity: Literal["info", "warning", "critical"]
    message: str


class ProfileSnapshot(BaseModel):
    """What the web app knows about the user, for verification."""

    full_name: str | None = None
    dob: date | None = None
    pan_masked: str | None = None
    pan_hash: str | None = None


class ExtractRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    report_id: str = Field(min_length=1, max_length=64)
    file_url: HttpUrl
    mime_type: Literal["application/pdf", "image/jpeg", "image/png"] = "application/pdf"
    # PDF password: used in memory only, never logged or stored (PRD §5.1).
    password: str | None = Field(default=None, max_length=64, repr=False)
    profile: ProfileSnapshot = Field(default_factory=ProfileSnapshot)
    # When set, the service answers 202 at once and POSTs the result here.
    callback_url: HttpUrl | None = None


ReportStatus = Literal["analysed", "needs_review", "rejected", "expired"]


class ExtractionResult(BaseModel):
    report_id: str
    status: ReportStatus
    bureau: Bureau | None = None
    source: Literal["direct", "aggregator"] | None = None
    report_date: date | None = None
    expires_at: date | None = None
    credit_score: int | None = None
    score_note: str | None = None
    confidence: float = 0.0
    anomaly_score: float | None = None
    flags: list[Flag] = Field(default_factory=list)
    extracted: ExtractedReport | None = None
    derived_features: dict[str, float | int | bool | None] = Field(default_factory=dict)
    field_confidence: dict[str, float] = Field(default_factory=dict)
    insights: dict = Field(default_factory=dict)
    parser_version: str
    error: str | None = None
