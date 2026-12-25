"""Regression tests: automated checks must never emit positive clearance."""
import unittest

from checks.check1_source import Check1Source
from checks.check2_reputation import Check2Reputation
from contracts.finding import EvidenceSource, FindingStatus
from evidence.claim_evaluator import ClaimEvaluator
from evidence.claim_extractor import ClaimExtractor


class TestNoPositiveClearance(unittest.TestCase):
    """Automated heuristics must abstain from positive verdicts on every path."""

    def test_evaluator_never_supports_favorable_claim(self):
        """Even favorable RCT-shaped sources must not yield SUPPORTED."""
        claim = ClaimExtractor().extract(
            "Berberine improves metabolic insulin sensitivity in adults"
        )
        sources = [
            EvidenceSource(
                source_type="PUBMED",
                identifier="99887766",
                title="A double-blind randomized placebo-controlled trial shows berberine significantly improves insulin sensitivity",
                url="https://pubmed.ncbi.nlm.nih.gov/99887766/",
                study_design="Double-Blind Randomized Controlled Trial",
                sample_size=300,
                is_human_study=True,
                key_outcome="Significant improvement in insulin sensitivity",
            )
        ]
        finding = ClaimEvaluator().evaluate(claim, sources)
        self.assertNotEqual(finding.status, FindingStatus.SUPPORTED)

    def test_check1_contact_info_is_not_credibility(self):
        """Disclosed contact info or named physicians must not yield SUPPORTED."""
        check = Check1Source()
        for meta in (
            {"entity_name": "Acme", "has_contact_info": True, "has_named_principals": True},
            {"entity_name": "Acme", "has_contact_info": True, "has_named_principals": True,
             "disclosed_physicians": ["Dr. Jane Doe"]},
        ):
            finding = check.evaluate(meta)
            self.assertNotEqual(finding.status, FindingStatus.SUPPORTED)

    def test_check2_zero_hit_is_not_clean_record(self):
        """No enforcement actions found must not yield SUPPORTED."""
        finding = Check2Reputation().evaluate("Acme Wellness", regulatory_hits=[])
        self.assertNotEqual(finding.status, FindingStatus.SUPPORTED)
        self.assertIn("not evidence of a clean record", finding.evidence_summary.lower())


if __name__ == "__main__":
    unittest.main()
