"""
Check 2: What is its track record?
Health Scam Checker

Evaluates regulatory enforcement history, FDA warning letters, FTC consent orders,
and consumer protection enforcement without computing an aggregate score.
"""

from typing import Dict, Any, List
from contracts.finding import CheckType, Finding, FindingStatus, MethodologyQuality, EvidenceSource


class Check2Reputation:
    """Evaluates regulatory compliance and historical enforcement track record."""

    def evaluate(self, brand_name: str, regulatory_hits: List[Dict[str, Any]] = None) -> Finding:
        hits = regulatory_hits or []
        safeguards = [
            "Track record assessment reflects public regulatory databases and formal enforcement actions; "
            "the absence of warning letters does not confirm product safety or therapeutic validity."
        ]
        limitations = []

        if hits:
            status = FindingStatus.CONTRADICTED
            sources = []
            for hit in hits:
                agency = hit.get("agency", "FDA/FTC")
                date = hit.get("date", "Recent")
                violation = hit.get("violation", "Unapproved new drug / Deceptive advertising claims")
                sources.append(EvidenceSource(
                    source_type="REGULATORY_ACTION",
                    identifier=f"{agency}-{date}",
                    title=f"{agency} Warning Letter / Enforcement Action against {brand_name}",
                    url=hit.get("url", "https://www.fda.gov/inspections-compliance-enforcement-and-criminal-investigations/warning-letters"),
                    study_design="Government Regulatory Enforcement",
                    study_status="Action Taken",
                    key_outcome=violation
                ))

            summary = (
                f"Regulatory records identify {len(hits)} formal warning letter(s) or enforcement action(s) "
                f"against '{brand_name}' regarding deceptive disease treatment claims or unapproved health assertions."
            )
        else:
            status = FindingStatus.INSUFFICIENT_EVIDENCE
            sources = [
                EvidenceSource(
                    source_type="REGULATORY_DATABASE",
                    identifier="FDA-FTC-SEARCH",
                    title="FDA Warning Letter Database & FTC Enforcement Database",
                    url="https://www.fda.gov/inspections-compliance-enforcement-and-criminal-investigations/warning-letters",
                    study_design="Public Enforcement Database Search",
                    study_status="No Actions Identified",
                    key_outcome="No documented federal enforcement actions found"
                )
            ]
            summary = (
                f"No formal FDA warning letters, FTC consent decrees, or state attorney general consumer enforcement "
                f"actions were identified for '{brand_name}'. Absence of records in searched databases is not evidence of a clean record.")
            limitations.append("Private consumer review forums and civil litigation were not comprehensively indexed.")

        return Finding(
            check_type=CheckType.CHECK_2_REPUTATION,
            claim=f"Regulatory compliance history of {brand_name}",
            status=status,
            evidence_summary=summary,
            methodology_quality=MethodologyQuality.HIGH,
            sources=sources,
            safeguards_applied=safeguards,
            limitations=limitations
        )
