"""
Methodological Quality and Limitations Assessor
Health Scam Checker - Check 3

Evaluates study designs, sample sizes, and risks of bias:
- Distinguishes human clinical evidence from animal models and in-vitro assays
- Assesses sample size adequacy
- Preserves explicit methodological limitations in every finding
"""

from typing import List, Tuple
from contracts.finding import EvidenceSource, MethodologyQuality


class QualityAssessor:
    """Assesses methodological strength and identifies study limitations."""

    def evaluate_quality(self, sources: List[EvidenceSource]) -> Tuple[MethodologyQuality, List[str]]:
        if not sources:
            return MethodologyQuality.UNSPECIFIED, ["No primary literature or registry records identified."]

        limitations: List[str] = []
        has_high = False
        has_moderate = False
        has_preclinical_only = True
        has_ongoing_trials = False

        human_sources = [s for s in sources if s.is_human_study]
        preclinical_sources = [s for s in sources if not s.is_human_study]

        if preclinical_sources and not human_sources:
            limitations.append(
                "Preclinical laboratory or animal models only: Physiological mechanisms in cell lines or rodents "
                "do not demonstrate clinical efficacy or safety in humans."
            )
            return MethodologyQuality.PRECLINICAL, limitations

        if preclinical_sources and human_sources:
            limitations.append(
                "Mixed evidence base: Preclinical laboratory mechanisms accompany early human studies; "
                "cellular findings must not be conflated with verified clinical outcomes."
            )

        for source in human_sources:
            design_lower = source.study_design.lower()
            status_upper = source.study_status.upper()

            # Check trial status
            if status_upper in ["RECRUITING", "ACTIVE, NOT RECRUITING", "ENROLLING BY INVITATION"]:
                has_ongoing_trials = True
                limitations.append(
                    f"Registered clinical trial ({source.identifier}) is currently {status_upper.lower()}; "
                    "registry enrollment demonstrates investigative hypothesis, never established clinical efficacy."
                )

            # Check sample size
            if source.sample_size is not None:
                if source.sample_size < 30:
                    limitations.append(
                        f"Very small participant cohort (n={source.sample_size} in {source.identifier}); "
                        "elevated vulnerability to random variation, wide confidence intervals, and publication bias."
                    )
                elif source.sample_size < 100:
                    limitations.append(
                        f"Modest sample size (n={source.sample_size} in {source.identifier}); "
                        "requires validation in larger multicenter trials."
                    )

            # Check design strength
            if "systematic review" in design_lower or "meta-analysis" in design_lower:
                has_high = True
            elif "double-blind" in design_lower and "randomized" in design_lower:
                if source.sample_size and source.sample_size >= 100:
                    has_high = True
                else:
                    has_moderate = True
            elif "randomized" in design_lower or "clinical trial" in design_lower:
                has_moderate = True
            elif "observational" in design_lower or "cohort" in design_lower:
                limitations.append(
                    f"Observational study design ({source.identifier}): observational associations cannot establish direct causality."
                )
                has_moderate = True
            else:
                limitations.append(f"Uncontrolled or pilot study design in {source.identifier}.")

        # Deduplicate limitations
        unique_limitations = list(dict.fromkeys(limitations))

        if has_high:
            return MethodologyQuality.HIGH, unique_limitations
        if has_moderate:
            return MethodologyQuality.MODERATE, unique_limitations
        if human_sources:
            return MethodologyQuality.LOW, unique_limitations
        return MethodologyQuality.PRECLINICAL, unique_limitations
