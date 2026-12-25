"""
Frozen Shared Finding Contract
Health Scam Checker

This contract is frozen and defines the standard finding data structure across
all three checks. No overall scam score or fourth check is permitted.
"""

from dataclasses import dataclass, field, asdict
from enum import Enum
from typing import List, Optional, Dict, Any


class CheckType(str, Enum):
    CHECK_1_SOURCE = "1. Who is behind it?"
    CHECK_2_REPUTATION = "2. What is its track record?"
    CHECK_3_EVIDENCE = "3. Does the evidence support the claim?"


class FindingStatus(str, Enum):
    SUPPORTED = "SUPPORTED"
    CONTRADICTED = "CONTRADICTED"
    INSUFFICIENT_EVIDENCE = "INSUFFICIENT_EVIDENCE"
    CONFLICTING_EVIDENCE = "CONFLICTING_EVIDENCE"
    UNADDRESSED = "UNADDRESSED"


class MethodologyQuality(str, Enum):
    HIGH = "HIGH"                    # Meta-analyses, systematic reviews, large double-blind RCTs
    MODERATE = "MODERATE"            # Small RCTs, controlled cohorts, well-designed observational
    LOW = "LOW"                      # Retrospective case series, uncontrolled pilots
    PRECLINICAL = "PRECLINICAL"      # Animal models, in-vitro/cell-culture, biochemical assays
    UNSPECIFIED = "UNSPECIFIED"


@dataclass
class EvidenceSource:
    source_type: str                 # "PUBMED", "CLINICAL_TRIALS_GOV", "OTHER"
    identifier: str                  # PMID (e.g., "32437633") or NCT ID (e.g., "NCT03388762")
    title: str
    url: str
    authors: str = ""
    year: Optional[str] = None
    journal_or_registry: str = ""
    study_design: str = "Unspecified"
    sample_size: Optional[int] = None
    study_status: str = "Published"  # "COMPLETED", "RECRUITING", "TERMINATED", "Published"
    is_human_study: bool = True
    key_outcome: str = ""


STANDARD_DISCLAIMER = (
    "This finding is an automated evidence analysis based on primary scientific literature "
    "and clinical trial registries. It does not constitute medical advice, diagnosis, or treatment "
    "recommendations. Consult a licensed healthcare provider before making medical decisions."
)


@dataclass
class Finding:
    check_type: CheckType
    claim: str
    status: FindingStatus
    evidence_summary: str
    methodology_quality: MethodologyQuality
    sources: List[EvidenceSource] = field(default_factory=list)
    safeguards_applied: List[str] = field(default_factory=list)
    limitations: List[str] = field(default_factory=list)
    disclaimer: str = STANDARD_DISCLAIMER

    def to_dict(self) -> Dict[str, Any]:
        data = asdict(self)
        data["check_type"] = self.check_type.value
        data["status"] = self.status.value
        data["methodology_quality"] = self.methodology_quality.value
        return data

    @classmethod
    def from_dict(cls, data: Dict[str, Any]) -> "Finding":
        sources = [EvidenceSource(**s) for s in data.get("sources", [])]
        return cls(
            check_type=CheckType(data["check_type"]),
            claim=data["claim"],
            status=FindingStatus(data["status"]),
            evidence_summary=data["evidence_summary"],
            methodology_quality=MethodologyQuality(data["methodology_quality"]),
            sources=sources,
            safeguards_applied=data.get("safeguards_applied", []),
            limitations=data.get("limitations", []),
            disclaimer=data.get("disclaimer", STANDARD_DISCLAIMER),
        )
