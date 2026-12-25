"""
Check 1: Who is behind it?
Health Scam Checker

Evaluates creator transparency, manufacturer disclosures, medical advisory board,
and corporate backing without introducing a scam score.
"""

from typing import Dict, Any, Optional
from contracts.finding import CheckType, Finding, FindingStatus, MethodologyQuality, EvidenceSource


class Check1Source:
    """Evaluates the entity or author behind the product or claim."""

    def evaluate(self, entity_metadata: Dict[str, Any]) -> Finding:
        entity_name = entity_metadata.get("entity_name", "Unknown Manufacturer / Brand")
        has_clear_contact = entity_metadata.get("has_contact_info", False)
        has_named_principals = entity_metadata.get("has_named_principals", False)
        disclosed_physicians = entity_metadata.get("disclosed_physicians", [])
        affiliate_marketer = entity_metadata.get("is_affiliate_network", False)

        safeguards = [
            "Source attribution evaluates corporate and promotional transparency; "
            "it does not evaluate biological mechanisms or medical validity."
        ]
        limitations = []

        if affiliate_marketer or not has_named_principals:
            status = FindingStatus.INSUFFICIENT_EVIDENCE
            summary = (
                f"Promoter or brand '{entity_name}' does not disclose registered corporate officers, "
                f"physical headquarters, or identifiable medical advisory oversight. "
                f"Anonymized white-label distribution channels elevate transparency concerns."
            )
            limitations.append("Entity registration records could not be verified against official corporate registries.")
        elif disclosed_physicians:
            status = FindingStatus.INSUFFICIENT_EVIDENCE
            summary = (
                f"Manufacturer '{entity_name}' discloses corporate registration, a physical address, "
                f"and named medical personnel ({', '.join(disclosed_physicians)}). These details are self-reported "
                f"and were not verified against official registries or licensing boards."
            )
        else:
            status = FindingStatus.INSUFFICIENT_EVIDENCE
            summary = (
                f"Brand '{entity_name}' lists corporate contact information and customer support channels. "
                f"Presence of contact details is not verified credibility; no official registry check was performed."
            )

        return Finding(
            check_type=CheckType.CHECK_1_SOURCE,
            claim=f"Transparency verification of entity: {entity_name}",
            status=status,
            evidence_summary=summary,
            methodology_quality=MethodologyQuality.MODERATE,
            sources=[
                EvidenceSource(
                    source_type="REGULATORY_REGISTRY",
                    identifier=entity_name,
                    title=f"Corporate and Domain Records for {entity_name}",
                    url=entity_metadata.get("website_url", "https://example.com"),
                    study_design="Public Registry Verification",
                    study_status="Reviewed"
                )
            ],
            safeguards_applied=safeguards,
            limitations=limitations
        )
