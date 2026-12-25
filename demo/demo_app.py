"""
Health Scam Checker - Live Demonstration & Verification Runner
Orchestrates the Three Checks, AI Signals Panel, and Capture Adapter.

Preserves:
1. Three-Check Architecture (Check 1: Source, Check 2: Reputation, Check 3: Evidence)
2. Frozen Shared Finding Contract
3. Module boundaries (Anh: Capture, Kevin: Medical Evidence)
4. Free services only (PubMed NCBI E-Utilities + ClinicalTrials.gov API v2)
5. Zero overall scam score (reports each check's findings independently)
"""

import os
import sys

# Ensure repository root is in python path
ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if ROOT_DIR not in sys.path:
    sys.path.insert(0, ROOT_DIR)

import json
from typing import Dict, Any, Optional

from contracts.finding import Finding
from checks.check1_source import Check1Source
from checks.check2_reputation import Check2Reputation
from checks.check3_evidence import Check3Evidence
from capture.adapters import CaptureAdapter, CaptureMode
from panels.ai_signals import AISignalsPanel
from governance.database_gatekeeper import SharedCompanyDatabaseGatekeeper


class HealthScamCheckerApp:
    """Master application controller coordinating modules across team boundaries."""

    def __init__(self, mode: CaptureMode = CaptureMode.DEMONSTRATION):
        self.capture_adapter = CaptureAdapter(mode=mode)
        self.check1 = Check1Source()
        self.check2 = Check2Reputation()
        self.check3 = Check3Evidence()
        self.ai_panel = AISignalsPanel()

    def run_full_evaluation(
        self,
        claim_text: str,
        brand_name: str = "Unknown Brand",
        entity_metadata: Optional[Dict[str, Any]] = None,
        regulatory_hits: Optional[list] = None,
        video_metadata: Optional[Dict[str, Any]] = None
    ) -> Dict[str, Any]:
        """
        Executes the three independent checks and AI Signals panel.
        Returns a complete, structured verification payload without computing a scam score.
        """
        # Execute Check 1: Who is behind it?
        meta = entity_metadata or {"entity_name": brand_name}
        finding_check1 = self.check1.evaluate(meta)

        # Execute Check 2: What is its track record?
        finding_check2 = self.check2.evaluate(brand_name=brand_name, regulatory_hits=regulatory_hits)

        # Execute Check 3: Does the evidence support the claim? (Kevin's live pipeline)
        finding_check3 = self.check3.evaluate(claim_text=claim_text)

        # Evaluate Content Origin / AI Signals Panel (strictly separated from checks)
        ai_signals_report = self.ai_panel.evaluate_signals(video_metadata or {})

        # Ensure Shared Company Database remains disabled
        db_persisted = False
        try:
            SharedCompanyDatabaseGatekeeper.save_finding(finding_check3.to_dict())
            db_persisted = True
        except RuntimeError:
            db_persisted = False  # Confirms gatekeeper prevented persistence

        return {
            "mode": self.capture_adapter.mode.value,
            "claim": claim_text,
            "brand": brand_name,
            "three_checks": {
                "check_1_source": finding_check1.to_dict(),
                "check_2_reputation": finding_check2.to_dict(),
                "check_3_evidence": finding_check3.to_dict(),
            },
            "ai_signals_panel": ai_signals_report.to_dict(),
            "governance": {
                "database_connected": SharedCompanyDatabaseGatekeeper.is_enabled(),
                "data_persisted": db_persisted,
                "privacy_mode": "Zero persistent storage (In-memory processing only)"
            }
        }


if __name__ == "__main__":
    app = HealthScamCheckerApp(mode=CaptureMode.DEMONSTRATION)
    sample_claim = "Berberine melts belly fat in 2 weeks like natural Ozempic without diet change"
    print("Running verification for sample claim:", sample_claim)
    result = app.run_full_evaluation(
        claim_text=sample_claim,
        brand_name="MiracleNutra Botanicals",
        video_metadata={"youtube_altered_or_synthetic": True}
    )
    print("\n--- CHECK 3 FINDING ---")
    c3 = result["three_checks"]["check_3_evidence"]
    print("Status:", c3["status"])
    print("Quality:", c3["methodology_quality"])
    print("Summary:", c3["evidence_summary"])
    print("Sources retrieved:", len(c3["sources"]))
    for s in c3["sources"][:3]:
        print(f"  - [{s['source_type']}] {s['identifier']}: {s['title'][:70]}... ({s['url']})")
    print("Safeguards applied:", len(c3["safeguards_applied"]))
    for sg in c3["safeguards_applied"]:
        print(f"  * {sg}")
