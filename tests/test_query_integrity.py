"""
Query Integrity Regression Tests
Health Scam Checker - Check 3

Locks in the brand-name retrieval fix:
- Unknown brand/product names (e.g. "Ferris Wheel", "BactoNova") must never
  become PubMed/ClinicalTrials query terms.
- Text with identifiable conditions but no known ingredient searches the
  condition/synonym space, not the brand string.
- Text with no identifiable biomedical entity yields ZERO queries and an
  honest UNADDRESSED finding instead of irrelevant literature dressed up as
  evidence.
"""

import unittest

from contracts.finding import FindingStatus
from evidence.claim_extractor import ClaimExtractor
from evidence.kevin_literature_adapter import KevinLiteratureAgentAdapter


class TestBrandNamesNeverBecomeQueries(unittest.TestCase):
    def setUp(self):
        self.extractor = ClaimExtractor()

    def test_brand_name_not_used_as_ingredient(self):
        sc = self.extractor.extract(
            "Ferris Wheel probiotic melts belly fat in 7 days, guaranteed natural cure"
        )
        self.assertNotIn("ferris", sc.ingredients)
        self.assertNotIn("wheel", sc.ingredients)
        for q in sc.search_queries:
            self.assertNotIn("ferris", q.lower())
            self.assertNotIn("wheel", q.lower())

    def test_condition_path_still_searches_relevant_terms(self):
        sc = self.extractor.extract(
            "Ferris Wheel probiotic melts belly fat in 7 days, guaranteed natural cure"
        )
        # The claim does mention belly fat, so a condition/synonym query must exist
        self.assertTrue(len(sc.search_queries) > 0)
        joined = " ".join(sc.search_queries).lower()
        self.assertTrue(
            any(term in joined for term in ["visceral fat", "obesity", "adipose", "weight"]),
            f"expected weight-related terms in queries, got: {sc.search_queries}",
        )

    def test_other_brand_names_also_excluded(self):
        sc = self.extractor.extract("BactoNova Plus gut health supplement boosts immunity")
        for q in sc.search_queries:
            self.assertNotIn("bactonova", q.lower())

    def test_generic_catchall_query_removed(self):
        sc = self.extractor.extract("BactoNova Plus by Ferris Wheel, amazing formula")
        self.assertEqual(sc.search_queries, [])


class TestHonestAbstention(unittest.TestCase):
    def test_zero_queries_returns_unaddressed_without_network(self):
        adapter = KevinLiteratureAgentAdapter()
        finding = adapter.retrieve_and_evaluate(
            "BactoNova Plus by Ferris Wheel, amazing formula"
        )
        self.assertEqual(finding.status, FindingStatus.UNADDRESSED)
        self.assertEqual(finding.sources, [])
        self.assertIn("no literature search was performed", finding.evidence_summary.lower())
        # Must not claim a lookup happened
        self.assertNotIn("returned no relevant", finding.evidence_summary.lower())

    def test_known_ingredient_path_unchanged(self):
        sc = ClaimExtractor().extract("Berberine lowers blood sugar in 2 weeks")
        self.assertTrue(any("berberine" in q for q in sc.search_queries))


class _FakeSource:
    def __init__(self):
        from contracts.finding import EvidenceSource
        self.source = EvidenceSource(
            source_type="PUBMED", identifier="00000000", title="Background RCT",
            url="https://pubmed.ncbi.nlm.nih.gov/00000000/", study_design="Randomized Controlled Trial",
        )


class _FakePubMed:
    def search_pmids(self, query, max_results=5):
        return ["00000000"]

    def fetch_summaries(self, pmids):
        return [_FakeSource().source]


class _FakeTrials:
    def search_trials(self, query, max_results=3):
        return []


class TestBackgroundLiteratureLabeling(unittest.TestCase):
    def test_condition_only_retrieval_is_labeled_background(self):
        adapter = KevinLiteratureAgentAdapter(
            pubmed_client=_FakePubMed(), trials_client=_FakeTrials()
        )
        finding = adapter.retrieve_and_evaluate(
            "Ferris Wheel probiotic melts belly fat in 7 days"
        )
        self.assertTrue(finding.sources, "expected background sources from fake client")
        joined = " ".join(finding.safeguards_applied).lower()
        self.assertIn("background literature boundary", joined)
        self.assertIn("not direct evidence", joined)
        self.assertTrue(
            any("applicability" in l.lower() and "unknown" in l.lower() for l in finding.limitations)
        )

    def test_ingredient_matched_retrieval_not_labeled_background(self):
        class IngredientPubMed(_FakePubMed):
            pass
        adapter = KevinLiteratureAgentAdapter(
            pubmed_client=IngredientPubMed(), trials_client=_FakeTrials()
        )
        finding = adapter.retrieve_and_evaluate("Berberine lowers blood sugar in 2 weeks")
        joined = " ".join(finding.safeguards_applied).lower()
        self.assertNotIn("background literature boundary", joined)


if __name__ == "__main__":
    unittest.main()
