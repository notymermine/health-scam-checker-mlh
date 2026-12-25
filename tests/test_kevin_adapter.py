"""Unit Tests: Kevin's Literature Adapter & Agent Compliance"""
import unittest
from evidence.kevin_literature_adapter import (
    KevinLiteratureAgentAdapter,
    KevinAgentComplianceAssessment,
)
from contracts.finding import CheckType, FindingStatus, EvidenceSource


class MockAgentWithPaidKey:
    """Simulates an external agent that improperly requires paid API keys."""
    def __init__(self):
        self.openai_api_key = "sk-test-fake-key"


class MockAgentFreeOnly:
    """Simulates a compliant teammate agent using free services."""
    def get_grounded_pmids(self, query):
        return ["12345"]


class TestKevinAdapter(unittest.TestCase):
    def test_compliance_flags_paid_api_keys(self):
        """Verifies paid API dependencies are flagged and rejected."""
        incompatible_agent = MockAgentWithPaidKey()
        assessment = KevinAgentComplianceAssessment.assess_agent(incompatible_agent)
        self.assertFalse(assessment["is_compatible"])
        self.assertTrue(assessment["has_paid_api_dependency"])
        self.assertFalse(assessment["uses_free_services_only"])

    def test_compliance_passes_free_agent(self):
        """Free-agent screen detects no paid keys but approves nothing automatically."""
        compliant_agent = MockAgentFreeOnly()
        assessment = KevinAgentComplianceAssessment.assess_agent(compliant_agent)
        # Absence of a detected paid key is the only positive fact; compatibility
        # and grounding remain unverified rather than auto-approved.
        self.assertIsNone(assessment["is_compatible"])
        self.assertFalse(assessment["has_paid_api_dependency"])
        self.assertIsNone(assessment["uses_free_services_only"])
        self.assertFalse(assessment["citation_grounding_verified"])

    def test_adapter_produces_valid_finding(self):
        """Verifies adapter returns compliant frozen Check 3 finding."""
        adapter = KevinLiteratureAgentAdapter()
        finding = adapter.retrieve_and_evaluate(
            claim_text="Berberine improves metabolic insulin sensitivity in adults",
            max_pubmed=2,
            max_trials=1
        )
        self.assertEqual(finding.check_type, CheckType.CHECK_3_EVIDENCE)
        self.assertIsInstance(finding.sources, list)
        self.assertIn("medical advice", finding.disclaimer.lower())


if __name__ == "__main__":
    unittest.main()
