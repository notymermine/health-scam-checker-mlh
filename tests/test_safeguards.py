"""Unit Tests: Critical Epistemic & Medical Safeguards"""
import unittest
from contracts.finding import (
    CheckType,
    FindingStatus,
    MethodologyQuality,
    EvidenceSource,
)
from evidence.claim_extractor import StructuredClaim
from evidence.claim_evaluator import ClaimEvaluator


class TestSafeguards(unittest.TestCase):
    def setUp(self):
        self.evaluator = ClaimEvaluator()

    def test_safeguard_absence_of_evidence_not_proof_of_falsehood(self):
        """Absence of studies must NEVER be presented as proof that a claim is false."""
        claim = StructuredClaim(
            raw_claim="Rare herb X completely eliminates joint inflammation overnight",
            ingredients=["rare herb x"],
            conditions=["joint inflammation"]
        )
        finding = self.evaluator.evaluate(claim=claim, sources=[])

        # Status must be INSUFFICIENT_EVIDENCE, NOT CONTRADICTED
        self.assertEqual(finding.status, FindingStatus.INSUFFICIENT_EVIDENCE)
        self.assertNotEqual(finding.status, FindingStatus.CONTRADICTED)
        self.assertTrue(any("absence of evidence" in s.lower() for s in finding.safeguards_applied))

    def test_safeguard_ingredient_mention_does_not_equal_claim_supported(self):
        """A study mentioning an ingredient does not automatically support a wild product claim."""
        claim = StructuredClaim(
            raw_claim="Berberine melts belly fat in 2 weeks without diet or exercise",
            ingredients=["berberine"],
            conditions=["belly fat", "weight loss"]
        )
        # Moderate study discussing berberine and glucose
        sources = [
            EvidenceSource(
                source_type="PUBMED",
                identifier="12345678",
                title="Modest glycemic improvements with berberine over 6 months",
                url="https://pubmed.ncbi.nlm.nih.gov/12345678/",
                study_design="Randomized Controlled Trial",
                sample_size=60,
                is_human_study=True
            )
        ]
        finding = self.evaluator.evaluate(claim=claim, sources=sources)

        # Extreme 2-week effortless claim must NOT be marked SUPPORTED
        self.assertNotEqual(finding.status, FindingStatus.SUPPORTED)
        self.assertEqual(finding.status, FindingStatus.INSUFFICIENT_EVIDENCE)
        self.assertTrue(any("ingredient attribution" in s.lower() for s in finding.safeguards_applied))

    def test_safeguard_preclinical_vs_human_clinical(self):
        """Distinguish human clinical evidence from animal and laboratory research."""
        claim = StructuredClaim(
            raw_claim="Curcumin nanospheres cure all glioblastoma tumors",
            ingredients=["curcumin"],
            conditions=["glioblastoma"]
        )
        sources = [
            EvidenceSource(
                source_type="PUBMED",
                identifier="22334455",
                title="Curcumin induces apoptosis in glioblastoma cell lines in vitro",
                url="https://pubmed.ncbi.nlm.nih.gov/22334455/",
                study_design="In-Vitro Cell Culture Study",
                is_human_study=False
            )
        ]
        finding = self.evaluator.evaluate(claim=claim, sources=sources)

        self.assertEqual(finding.methodology_quality, MethodologyQuality.PRECLINICAL)
        self.assertEqual(finding.status, FindingStatus.INSUFFICIENT_EVIDENCE)
        self.assertTrue(any("preclinical boundary" in s.lower() for s in finding.safeguards_applied))

    def test_safeguard_ongoing_trials_not_proof_of_efficacy(self):
        """Do not treat registered or ongoing clinical trials as proof of efficacy."""
        claim = StructuredClaim(
            raw_claim="Ashwagandha reverses cognitive decline in Alzheimer patients",
            ingredients=["ashwagandha"],
            conditions=["alzheimer"]
        )
        sources = [
            EvidenceSource(
                source_type="CLINICAL_TRIALS_GOV",
                identifier="NCT09999999",
                title="Phase 2 Study of Ashwagandha in Mild Alzheimer Disease",
                url="https://clinicaltrials.gov/study/NCT09999999",
                study_design="Interventional, Randomized, Double-Blind",
                study_status="RECRUITING",
                sample_size=80,
                is_human_study=True
            )
        ]
        finding = self.evaluator.evaluate(claim=claim, sources=sources)

        self.assertTrue(any("clinical trial registry safeguard" in s.lower() for s in finding.safeguards_applied))
        self.assertNotEqual(finding.status, FindingStatus.SUPPORTED)

    def test_safeguard_correlation_vs_causation(self):
        """Epidemiological/observational studies must not be conflated with direct causation."""
        claim = StructuredClaim(
            raw_claim="Coffee consumption prevents cardiovascular disease",
            ingredients=["coffee"],
            conditions=["cardiovascular disease"]
        )
        sources = [
            EvidenceSource(
                source_type="PUBMED",
                identifier="33445566",
                title="Observational cohort study on daily coffee consumption and cardiovascular risk",
                url="https://pubmed.ncbi.nlm.nih.gov/33445566/",
                study_design="Observational Cohort Study",
                sample_size=12000,
                is_human_study=True
            )
        ]
        finding = self.evaluator.evaluate(claim=claim, sources=sources)

        self.assertTrue(any("causal inference" in s.lower() for s in finding.safeguards_applied))


if __name__ == "__main__":
    unittest.main()
