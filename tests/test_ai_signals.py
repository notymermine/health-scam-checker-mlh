"""Unit Tests: AI Signals Panel & Distinctions"""
import unittest
from panels.ai_signals import (
    AISignalsPanel,
    PlatformDisclosure,
    ProvenanceStatus,
)


class TestAISignalsPanel(unittest.TestCase):
    def setUp(self):
        self.panel = AISignalsPanel()

    def test_missing_label_is_unknown_never_authentic(self):
        """Missing AI label means unknown origin, NOT authentic."""
        report = self.panel.evaluate_signals({})
        self.assertEqual(report.platform_label, PlatformDisclosure.NO_LABEL_FOUND)
        self.assertNotEqual(report.platform_label, PlatformDisclosure.LABEL_PRESENT_NATURAL)
        self.assertIn("UNKNOWN", report.platform_details)

    def test_youtube_synthetic_label_detected(self):
        report = self.panel.evaluate_signals({"youtube_altered_or_synthetic": True})
        self.assertEqual(report.platform_label, PlatformDisclosure.LABEL_PRESENT_SYNTHETIC)
        self.assertIn("Altered or Synthetic Content", report.platform_details)

    def test_c2pa_provenance(self):
        report = self.panel.evaluate_signals({
            "c2pa_manifest": {
                "valid": True,
                "issuer": "Sony Camera Authority",
                "generator": "ILCE-7M4"
            }
        })
        self.assertEqual(report.provenance_status, ProvenanceStatus.VERIFIED_C2PA)
        self.assertIn("Sony Camera Authority", report.provenance_details)

    def test_critical_distinction_disclaimer(self):
        report = self.panel.evaluate_signals({})
        self.assertIn("AI origin signals do NOT determine scientific truth", report.critical_distinction_notice)


if __name__ == "__main__":
    unittest.main()
