"""Unit Tests: Claim Extraction & Quality Assessment"""
import unittest
from evidence.claim_extractor import ClaimExtractor
from evidence.quality_assessor import QualityAssessor
from contracts.finding import EvidenceSource, MethodologyQuality


class TestEvidenceComponents(unittest.TestCase):
    def setUp(self):
        self.extractor = ClaimExtractor()
        self.assessor = QualityAssessor()

    def test_claim_extractor_entities(self):
        claim = "Berberine melts belly fat in 2 weeks like natural Ozempic in women"
        structured = self.extractor.extract(claim)

        self.assertIn("berberine", structured.ingredients)
        self.assertTrue(any(c in ["belly fat", "weight loss"] for c in structured.conditions))
        self.assertIn("women", structured.populations)
        self.assertTrue(len(structured.search_queries) > 0)
        self.assertTrue(any("berberine" in q for q in structured.search_queries))

    def test_quality_assessor_preclinical(self):
        sources = [
            EvidenceSource(
                source_type="PUBMED",
                identifier="11223344",
                title="Effects of berberine on adipocytes in mice",
                url="https://pubmed.ncbi.nlm.nih.gov/11223344/",
                study_design="Preclinical Laboratory/Animal Study",
                is_human_study=False
            )
        ]
        quality, limitations = self.assessor.evaluate_quality(sources)
        self.assertEqual(quality, MethodologyQuality.PRECLINICAL)
        self.assertTrue(any("animal" in l.lower() for l in limitations))

    def test_quality_assessor_large_rct(self):
        sources = [
            EvidenceSource(
                source_type="PUBMED",
                identifier="99887766",
                title="A double-blind randomized placebo-controlled trial of berberine",
                url="https://pubmed.ncbi.nlm.nih.gov/99887766/",
                study_design="Double-Blind Randomized Controlled Trial",
                sample_size=150,
                is_human_study=True
            )
        ]
        quality, limitations = self.assessor.evaluate_quality(sources)
        self.assertEqual(quality, MethodologyQuality.HIGH)

    def test_quality_assessor_small_pilot(self):
        sources = [
            EvidenceSource(
                source_type="PUBMED",
                identifier="55667788",
                title="Pilot study of berberine in 15 participants",
                url="https://pubmed.ncbi.nlm.nih.gov/55667788/",
                study_design="Clinical Trial",
                sample_size=15,
                is_human_study=True
            )
        ]
        quality, limitations = self.assessor.evaluate_quality(sources)
        self.assertEqual(quality, MethodologyQuality.MODERATE)
        self.assertTrue(any("small participant cohort" in l.lower() for l in limitations))


if __name__ == "__main__":
    unittest.main()
