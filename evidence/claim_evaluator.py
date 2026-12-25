"""
Biomedical Claim Evaluator with Critical Safeguards
Health Scam Checker - Check 3

Synthesizes retrieved primary literature and trial records against advertised claims:
- Enforces strict epistemic safeguards (absence != falsehood, correlation != causation, etc.)
- Categorizes findings: SUPPORTED, CONTRADICTED, INSUFFICIENT_EVIDENCE, CONFLICTING_EVIDENCE, UNADDRESSED
- Produces rigorous, balanced evidence summaries
"""

import re
from typing import List, Dict, Any, Tuple

from contracts.finding import (
    CheckType,
    Finding,
    FindingStatus,
    MethodologyQuality,
    EvidenceSource,
    STANDARD_DISCLAIMER,
)
from evidence.claim_extractor import StructuredClaim
from evidence.quality_assessor import QualityAssessor


class ClaimEvaluator:
    """Evaluates whether scientific evidence supports, contradicts, or fails to address health claims."""

    def __init__(self, quality_assessor: QualityAssessor = None):
        self.quality_assessor = quality_assessor or QualityAssessor()

    def evaluate(self, claim: StructuredClaim, sources: List[EvidenceSource]) -> Finding:
        safeguards_applied: List[str] = []

        # Safeguard 7: Universal medical advice disclaimer
        safeguards_applied.append(
            "Medical Disclaimer: Automated scientific synthesis for consumer media literacy; "
            "never substitutes for consultation with a licensed clinical physician."
        )

        # Safeguard 1: Absence of studies is not proof of falsehood
        if not sources:
            safeguards_applied.append(
                "Epistemic Safeguard (Absence of Evidence): The absence of indexed studies in primary databases "
                "must never be interpreted as clinical proof that an assertion is false; it indicates an unverified claim."
            )
            return Finding(
                check_type=CheckType.CHECK_3_EVIDENCE,
                claim=claim.raw_claim,
                status=FindingStatus.INSUFFICIENT_EVIDENCE,
                evidence_summary=(
                    f"No peer-reviewed randomized controlled trials or registered clinical trial records "
                    f"were identified evaluating the specific claim: '{claim.raw_claim}'. "
                    f"Scientific evidence is currently insufficient to substantiate or refute efficacy."
                ),
                methodology_quality=MethodologyQuality.UNSPECIFIED,
                sources=[],
                safeguards_applied=safeguards_applied,
                limitations=["Search of PubMed and ClinicalTrials.gov returned no relevant primary records."]
            )

        # Evaluate methodological quality and extract limitations
        quality, limitations = self.quality_assessor.evaluate_quality(sources)

        # Check for preclinical vs human evidence
        human_sources = [s for s in sources if s.is_human_study]
        preclinical_sources = [s for s in sources if not s.is_human_study]

        # Safeguard 3: Distinguish human evidence from animal/lab
        if preclinical_sources:
            safeguards_applied.append(
                "Preclinical Boundary Safeguard: In-vitro biochemical assays and rodent animal models "
                "demonstrate biological plausibility only; they cannot establish therapeutic efficacy or safety in humans."
            )

        # Safeguard 5: Ongoing trials are not proof of efficacy
        ongoing_trials = [s for s in sources if s.source_type == "CLINICAL_TRIALS_GOV" and s.study_status.upper() in [
            "RECRUITING", "ACTIVE, NOT RECRUITING", "ENROLLING BY INVITATION", "NOT YET RECRUITING"
        ]]
        if ongoing_trials:
            safeguards_applied.append(
                "Clinical Trial Registry Safeguard: Registered and ongoing clinical trials represent investigative protocols, "
                "not published scientific evidence or confirmation of clinical benefit."
            )

        # Safeguard 2: Ingredient mention != claim supported
        safeguards_applied.append(
            "Ingredient Attribution Safeguard: The presence of studies mentioning an ingredient does not validate "
            "commercial product claims, proprietary blends, unverified dosages, or rapid effect timelines."
        )

        # Safeguard 4: Correlation vs Causation
        has_observational = any("observational" in s.study_design.lower() or "cohort" in s.study_design.lower() for s in human_sources)
        if has_observational:
            safeguards_applied.append(
                "Causal Inference Safeguard: Epidemiological and observational associations cannot prove direct causality "
                "due to unmeasured confounding variables and lifestyle covariates."
            )

        # Analyze alignment with the specific advertised claim
        status, evidence_summary = self._determine_status_and_summary(
            claim=claim,
            sources=sources,
            human_sources=human_sources,
            quality=quality,
            limitations=limitations
        )

        return Finding(
            check_type=CheckType.CHECK_3_EVIDENCE,
            claim=claim.raw_claim,
            status=status,
            evidence_summary=evidence_summary,
            methodology_quality=quality,
            sources=sources,
            safeguards_applied=safeguards_applied,
            limitations=limitations
        )

    def _determine_status_and_summary(
        self,
        claim: StructuredClaim,
        sources: List[EvidenceSource],
        human_sources: List[EvidenceSource],
        quality: MethodologyQuality,
        limitations: List[str]
    ) -> Tuple[FindingStatus, str]:

        raw_lower = claim.raw_claim.lower()
        has_hyperbolic_claims = any(w in raw_lower for w in [
            "cure", "miracle", "melts belly fat", "in 2 weeks", "in 7 days", "in 24 hours",
            "reverses aging", "natural ozempic", "guaranteed", "without diet", "without exercise"
        ])

        titles_text = " ".join([s.title.lower() for s in sources])

        # Check if the retrieved research fails to address the condition
        condition_addressed = any(cond in titles_text for cond in claim.conditions) or not claim.conditions
        if not condition_addressed and not human_sources:
            return (
                FindingStatus.UNADDRESSED,
                f"Retrieved publications discuss the ingredient ({', '.join(claim.ingredients) or 'compound'}), "
                f"but do not evaluate the target condition or advertised outcome ({', '.join(claim.conditions)})."
            )

        # Preclinical only
        if quality == MethodologyQuality.PRECLINICAL or not human_sources:
            return (
                FindingStatus.INSUFFICIENT_EVIDENCE,
                f"Available literature on {', '.join(claim.ingredients) or 'this compound'} is limited to preclinical "
                f"laboratory, cellular, or animal models. While theoretical mechanisms exist, there is insufficient human "
                f"clinical evidence to substantiate the advertised claim: '{claim.raw_claim}'."
            )

        # Look for contradictory signals or debunking studies
        contradictory_keywords = ["ineffective", "no significant effect", "fails to", "no difference compared to placebo", "inefficacy"]
        has_contradictory = any(kw in titles_text for kw in contradictory_keywords)

        # Hyperbolic / extreme claims (e.g. "cures diabetes in 2 weeks without diet") contradicted by standard science
        if has_hyperbolic_claims:
            if has_contradictory:
                return (
                    FindingStatus.CONTRADICTED,
                    f"Controlled clinical evaluations do not substantiate the claim. Published research demonstrates that "
                    f"'{claim.raw_claim}' is unsupported, and clinical trials show no significant effect matching this rapid "
                    f"or curative advertising assertion."
                )
            else:
                return (
                    FindingStatus.INSUFFICIENT_EVIDENCE,
                    f"While preliminary human studies investigate {', '.join(claim.ingredients) or 'this ingredient'} for "
                    f"{', '.join(claim.conditions) or 'metabolic health'}, robust evidence does NOT support the extraordinary "
                    f"advertising assertion ('{claim.raw_claim}'). Clinically significant effects require lifestyle interventions, "
                    f"and commercial claims of rapid or effortless results exceed scientific consensus."
                )

        # Check for conflicting evidence
        positive_keywords = ["improves", "reduces", "beneficial", "efficacy", "effective"]
        neutral_keywords = ["modest", "no significant", "limited", "inconclusive", "mixed"]

        pos_count = sum(1 for kw in positive_keywords if kw in titles_text)
        neu_count = sum(1 for kw in neutral_keywords if kw in titles_text)

        if pos_count > 0 and neu_count > 0:
            return (
                FindingStatus.CONFLICTING_EVIDENCE,
                f"The clinical evidence regarding {', '.join(claim.ingredients)} for {', '.join(claim.conditions)} "
                f"is conflicting. Some clinical trials report modest biomarkers improvements, whereas other investigations "
                f"observe no statistically significant divergence from placebo."
            )

        if quality == MethodologyQuality.HIGH and pos_count > 0 and not has_hyperbolic_claims:
            return (
                FindingStatus.INSUFFICIENT_EVIDENCE,
                f"Retrieved human studies report favorable results for {', '.join(claim.ingredients)} on "
                f"{', '.join(claim.conditions)}, but automated title/abstract screening cannot confirm the advertised "
                f"claim: it does not appraise full-text methodology, dose equivalence, or population match. "
                f"These records require human critical appraisal before any efficacy conclusion."
            )

        # Default responsible finding
        return (
            FindingStatus.INSUFFICIENT_EVIDENCE,
            f"Preliminary clinical studies exist, but the overall evidence base is limited by modest sample sizes or "
            f"variations in study design. Current evidence is insufficient to authoritatively confirm the advertised claim."
        )
