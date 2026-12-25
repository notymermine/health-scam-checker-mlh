"""Unit Tests: Frozen Shared Finding Contract"""
import unittest
from contracts.finding import (
    CheckType,
    FindingStatus,
    MethodologyQuality,
    EvidenceSource,
    Finding,
    STANDARD_DISCLAIMER,
)


class TestFrozenFindingContract(unittest.TestCase):
    def test_three_checks_only(self):
        """Verifies exactly three checks exist in the architecture."""
        checks = list(CheckType)
        self.assertEqual(len(checks), 3)
        self.assertIn(CheckType.CHECK_1_SOURCE, checks)
        self.assertIn(CheckType.CHECK_2_REPUTATION, checks)
        self.assertIn(CheckType.CHECK_3_EVIDENCE, checks)

    def test_serialization_roundtrip(self):
        """Ensures findings serialize and deserialize without loss."""
        source = EvidenceSource(
            source_type="PUBMED",
            identifier="32437633",
            title="Randomized controlled trial of compound X",
            url="https://pubmed.ncbi.nlm.nih.gov/32437633/",
            authors="Smith J, Doe A",
            year="2020",
            journal_or_registry="Lancet",
            study_design="Double-Blind RCT",
            sample_size=120,
            study_status="Published",
            is_human_study=True
        )

        finding = Finding(
            check_type=CheckType.CHECK_3_EVIDENCE,
            claim="Compound X improves metabolic rate",
            status=FindingStatus.SUPPORTED,
            evidence_summary="Double-blind RCT confirmed outcome in 120 adults.",
            methodology_quality=MethodologyQuality.HIGH,
            sources=[source],
            safeguards_applied=["Not medical advice"],
            limitations=["Limited to 12 weeks duration"]
        )

        data = finding.to_dict()
        self.assertEqual(data["check_type"], "3. Does the evidence support the claim?")
        self.assertEqual(data["status"], "SUPPORTED")
        self.assertEqual(data["methodology_quality"], "HIGH")
        self.assertEqual(len(data["sources"]), 1)

        restored = Finding.from_dict(data)
        self.assertEqual(restored.check_type, CheckType.CHECK_3_EVIDENCE)
        self.assertEqual(restored.status, FindingStatus.SUPPORTED)
        self.assertEqual(restored.sources[0].identifier, "32437633")
        self.assertEqual(restored.sources[0].sample_size, 120)

    def test_medical_disclaimer_presence(self):
        """Ensures default medical disclaimer is always attached."""
        finding = Finding(
            check_type=CheckType.CHECK_3_EVIDENCE,
            claim="Herbal compound Z cures arthritis",
            status=FindingStatus.INSUFFICIENT_EVIDENCE,
            evidence_summary="No trials found.",
            methodology_quality=MethodologyQuality.UNSPECIFIED
        )
        self.assertIn("does not constitute medical advice", finding.disclaimer.lower())


if __name__ == "__main__":
    unittest.main()
