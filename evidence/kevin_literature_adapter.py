"""
Kevin's Literature Agent Adapter
Health Scam Checker - Module Boundary: Medical Evidence (Kevin)

Integrates Kevin's medical evidence retrieval capabilities with Check 3:
- Provides a clean adapter bridging Kevin's module to the frozen Finding contract
- Verifies compatibility, dependencies, licensing, and hackathon AI compliance
- Enforces zero-cost rule: relies exclusively on free PubMed E-utilities and ClinicalTrials.gov API v2
- Protects against citation hallucinations by grounding all findings in verified PMIDs and NCT IDs
"""

import time
from typing import List, Optional, Dict, Any

from contracts.finding import Finding, FindingStatus, EvidenceSource, CheckType, MethodologyQuality, STANDARD_DISCLAIMER
from evidence.claim_extractor import ClaimExtractor, StructuredClaim
from evidence.pubmed_client import PubMedClient
from evidence.clinicaltrials_client import ClinicalTrialsClient
from evidence.quality_assessor import QualityAssessor
from evidence.claim_evaluator import ClaimEvaluator


class KevinAgentComplianceAssessment:
    """Evaluates compatibility, dependencies, and hackathon AI compliance."""

    @staticmethod
    def assess_agent(agent_instance: Any = None) -> Dict[str, Any]:
        """Audit third-party or teammate agent against hackathon constraints."""
        assessment = {
            # Honest defaults: nothing here has been verified by this automated check.
            "is_compatible": None,
            "has_paid_api_dependency": False,
            "uses_free_services_only": None,
            "citation_grounding_verified": False,
            "rate_limit_compliant": None,
            "notes": ["Automated compatibility screen only; compatibility, citation grounding, and rate-limit compliance were NOT verified."]
        }

        if agent_instance is None:
            assessment["notes"].append("Using native zero-cost live retrieval pipeline (NCBI E-utilities & ClinicalTrials.gov API v2).")
            return assessment

        # Check for paid API keys or environment variables
        paid_indicators = ["OPENAI_API_KEY", "ANTHROPIC_API_KEY", "SERPAPI_KEY", "COHERE_API_KEY"]
        for key in paid_indicators:
            if hasattr(agent_instance, key.lower()) or getattr(agent_instance, "requires_" + key.lower(), False):
                assessment["has_paid_api_dependency"] = True
                assessment["uses_free_services_only"] = False
                assessment["is_compatible"] = False
                assessment["notes"].append(f"Incompatible: Requires paid API credential '{key}', violating free services rule.")

        # Check citation grounding
        if not hasattr(agent_instance, "get_grounded_pmids"):
            assessment["notes"].append("Warning: External agent must guarantee zero citation hallucination via verified PMIDs.")

        return assessment


class KevinLiteratureAgentAdapter:
    """
    Adapter implementing Kevin's module ownership for Check 3.
    Retrieves live medical literature and registers clinical trials.
    """

    def __init__(
        self,
        extractor: Optional[ClaimExtractor] = None,
        pubmed_client: Optional[PubMedClient] = None,
        trials_client: Optional[ClinicalTrialsClient] = None,
        evaluator: Optional[ClaimEvaluator] = None,
        external_agent: Optional[Any] = None
    ):
        self.extractor = extractor or ClaimExtractor()
        self.pubmed_client = pubmed_client or PubMedClient()
        self.trials_client = trials_client or ClinicalTrialsClient()
        self.evaluator = evaluator or ClaimEvaluator()
        self.external_agent = external_agent

        # Run compliance audit on initialization
        self.compliance_audit = KevinAgentComplianceAssessment.assess_agent(external_agent)

    def retrieve_and_evaluate(self, claim_text: str, max_pubmed: int = 4, max_trials: int = 3) -> Finding:
        """
        Accepts raw advertising claim text, performs live retrieval across PubMed
        and ClinicalTrials.gov, and produces a frozen Finding object.
        """
        # Step 1: Extract structured biomedical entities
        structured_claim = self.extractor.extract(claim_text)

        # Honest abstention: when the text contains no identifiable ingredient,
        # condition, or outcome, there is nothing a literature database can
        # answer. Never fabricate a query from brand names or generic terms.
        if not structured_claim.search_queries:
            return Finding(
                check_type=CheckType.CHECK_3_EVIDENCE,
                claim=structured_claim.raw_claim,
                status=FindingStatus.UNADDRESSED,
                evidence_summary=(
                    "No identifiable active ingredient, condition, or claimed outcome could be "
                    "extracted from the scanned text, so no literature search was performed. "
                    "Brand or product names are not searchable biomedical entities. "
                    "Rescan with the ingredient list or claim wording visible to run this check."
                ),
                methodology_quality=MethodologyQuality.UNSPECIFIED,
                sources=[],
                safeguards_applied=[
                    "Medical Disclaimer: Automated scientific synthesis for consumer media literacy; "
                    "never substitutes for consultation with a licensed clinical physician.",
                    "Query Integrity Safeguard: literature databases were not queried with brand names, "
                    "product names, or generic catch-all terms, which would return irrelevant records.",
                ],
                limitations=[
                    "No searchable biomedical entity was identified in the provided text; the evidence check could not run."
                ],
                disclaimer=STANDARD_DISCLAIMER,
            )

        # Step 2: Search primary sources using targeted queries
        all_sources: List[EvidenceSource] = []
        seen_identifiers = set()

        for query in structured_claim.search_queries[:2]:
            # PubMed live search
            pmids = self.pubmed_client.search_pmids(query, max_results=max_pubmed)
            new_pmids = [p for p in pmids if p not in seen_identifiers]
            if new_pmids:
                summaries = self.pubmed_client.fetch_summaries(new_pmids)
                for s in summaries:
                    if s.identifier not in seen_identifiers:
                        seen_identifiers.add(s.identifier)
                        all_sources.append(s)

            # ClinicalTrials.gov live search
            trials = self.trials_client.search_trials(query, max_results=max_trials)
            for t in trials:
                if t.identifier not in seen_identifiers:
                    seen_identifiers.add(t.identifier)
                    all_sources.append(t)

            if len(all_sources) >= (max_pubmed + max_trials):
                break

        # Step 3: Evaluate evidence against claim adhering to all safeguards
        finding = self.evaluator.evaluate(claim=structured_claim, sources=all_sources)

        # Background-literature boundary: when no specific ingredient/compound was
        # identified, retrieved records concern the general condition or claim area
        # only. They are not studies of the named product, its formula, or its dose,
        # and must never be presented as direct evidence for it.
        if all_sources and not structured_claim.ingredients:
            finding.safeguards_applied.append(
                "Background Literature Boundary: no specific active ingredient was identified in the "
                "scanned text; the retrieved records address the general condition or claim area, not "
                "the named product, its formulation, dosage, or timeline. They are background context, "
                "not direct evidence for or against this product."
            )
            finding.limitations.append(
                "Ingredient-level match unavailable: literature was retrieved on condition-level terms "
                "only; applicability of any cited study to this product is unknown."
            )
        return finding
