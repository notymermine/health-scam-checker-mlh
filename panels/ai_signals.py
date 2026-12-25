"""
AI Signals Panel
Health Scam Checker - Component: Content Provenance & Disclosures

Displays content origin and platform disclosure metadata:
- Strictly separated from the 3 health checks
- Platform labels (e.g., YouTube 'Altered or Synthetic Content' disclosure)
- C2PA / Content Credentials provenance
- Missing label is explicitly labeled UNKNOWN, never AUTHENTIC
- Never influences medical claim truth evaluation
"""

from dataclasses import dataclass, asdict
from enum import Enum
from typing import Optional, Dict, Any, List


class PlatformDisclosure(str, Enum):
    LABEL_PRESENT_SYNTHETIC = "DISCLOSED_SYNTHETIC_OR_ALTERED"
    LABEL_PRESENT_NATURAL = "DISCLOSED_AUTHENTIC_RECORDING"
    NO_LABEL_FOUND = "UNKNOWN_NO_PLATFORM_DISCLOSURE"


class ProvenanceStatus(str, Enum):
    VERIFIED_C2PA = "VERIFIED_C2PA_CREDENTIALS"
    INVALID_MANIFEST = "TAMPERED_OR_CORRUPTED_MANIFEST"
    NO_PROVENANCE = "NO_DIGITAL_PROVENANCE_METADATA"


@dataclass
class AISignalsReport:
    platform_label: PlatformDisclosure
    platform_details: str
    provenance_status: ProvenanceStatus
    provenance_details: str
    content_origin_indicators: List[str]
    critical_distinction_notice: str = (
        "CRITICAL DISTINCTION: AI origin signals do NOT determine scientific truth or product efficacy. "
        "A missing AI label indicates 'Unknown Origin', NOT that the content is authentic human speech or true medical fact. "
        "Medical assertions are evaluated exclusively through Check 3 primary literature retrieval."
    )

    def to_dict(self) -> Dict[str, Any]:
        return asdict(self)


class AISignalsPanel:
    """Extracts and formats platform disclosures and provenance metadata."""

    def evaluate_signals(self, video_metadata: Dict[str, Any]) -> AISignalsReport:
        yt_synthetic = video_metadata.get("youtube_altered_or_synthetic", None)
        c2pa_data = video_metadata.get("c2pa_manifest", None)

        # 1. Platform Disclosure
        if yt_synthetic is True:
            platform_label = PlatformDisclosure.LABEL_PRESENT_SYNTHETIC
            platform_details = "Platform Disclosure: Creator or YouTube flagged this media as 'Altered or Synthetic Content'."
        elif yt_synthetic is False:
            platform_label = PlatformDisclosure.LABEL_PRESENT_NATURAL
            platform_details = "Platform Disclosure: Platform-verified real capture."
        else:
            platform_label = PlatformDisclosure.NO_LABEL_FOUND
            platform_details = "No platform AI disclosure attached. Label status is UNKNOWN (does not imply authentic)."

        # 2. Content Provenance (C2PA / Content Credentials)
        indicators = []
        if c2pa_data:
            if c2pa_data.get("valid", False):
                provenance_status = ProvenanceStatus.VERIFIED_C2PA
                provenance_details = f"C2PA Manifest Verified: Signed by '{c2pa_data.get('issuer', 'Author')}'."
                indicators.append(f"Recorded with: {c2pa_data.get('generator', 'Unknown Tool')}")
            else:
                provenance_status = ProvenanceStatus.INVALID_MANIFEST
                provenance_details = "C2PA Manifest signature verification failed or was altered."
        else:
            provenance_status = ProvenanceStatus.NO_PROVENANCE
            provenance_details = "No cryptographic C2PA or IPTC digital source credentials found."

        if not indicators:
            indicators.append("Standard web video container without origin metadata.")

        return AISignalsReport(
            platform_label=platform_label,
            platform_details=platform_details,
            provenance_status=provenance_status,
            provenance_details=provenance_details,
            content_origin_indicators=indicators
        )
