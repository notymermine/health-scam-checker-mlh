"""
Free ClinicalTrials.gov Client using API v2
Health Scam Checker - Check 3

Official ClinicalTrials.gov REST API v2:
- Free access, no API key required
- Direct protocol and results parsing
- Distinguishes completed vs recruiting/ongoing trials
"""

import json
import time
import urllib.parse
import urllib.request
from typing import List, Dict, Any, Optional

from contracts.finding import EvidenceSource

CTG_BASE_URL = "https://clinicaltrials.gov/api/v2/studies"
USER_AGENT = "HealthScamChecker-ClinicalTrialsClient/1.0 (Hackathon Verification)"


class ClinicalTrialsClient:
    """Interacts with ClinicalTrials.gov REST API v2."""

    def __init__(self, min_delay_sec: float = 0.35):
        self.min_delay_sec = min_delay_sec
        self._last_request_time = 0.0

    def _throttle(self):
        now = time.time()
        elapsed = now - self._last_request_time
        if elapsed < self.min_delay_sec:
            time.sleep(self.min_delay_sec - elapsed)
        self._last_request_time = time.time()

    def search_trials(self, query: str, max_results: int = 5) -> List[EvidenceSource]:
        """Search ClinicalTrials.gov for registered clinical trials."""
        self._throttle()

        params = {
            "query.term": query,
            "pageSize": str(max_results),
            "sort": "@relevance"
        }
        url = f"{CTG_BASE_URL}?{urllib.parse.urlencode(params)}"
        req = urllib.request.Request(
            url,
            headers={"User-Agent": USER_AGENT, "Accept": "application/json"}
        )

        try:
            with urllib.request.urlopen(req, timeout=12) as response:
                raw_json = response.read().decode("utf-8")
                data = json.loads(raw_json)

            studies_raw = data.get("studies", [])
            sources: List[EvidenceSource] = []

            for item in studies_raw:
                protocol = item.get("protocolSection", {})
                ident = protocol.get("identificationModule", {})
                status_mod = protocol.get("statusModule", {})
                design_mod = protocol.get("designModule", {})
                eligibility_mod = protocol.get("eligibilityModule", {})
                sponsor_mod = protocol.get("sponsorCollaboratorsModule", {})

                nct_id = ident.get("nctId", "")
                title = ident.get("briefTitle", "")
                overall_status = status_mod.get("overallStatus", "UNKNOWN")

                study_type = design_mod.get("studyType", "Interventional")
                design_info = design_mod.get("designInfo", {})
                allocation = design_info.get("allocation", "")
                masking_info = design_info.get("maskingInfo", {})
                masking = masking_info.get("masking", "")

                design_desc_parts = [study_type]
                if allocation and allocation != "NA":
                    design_desc_parts.append(allocation.title())
                if masking and masking != "NONE":
                    design_desc_parts.append(f"{masking.title()}-Blind")
                study_design = ", ".join(design_desc_parts)

                enrollment_info = design_mod.get("enrollmentInfo", {})
                sample_size = enrollment_info.get("count")

                lead_sponsor = sponsor_mod.get("leadSponsor", {}).get("name", "")

                url_link = f"https://clinicaltrials.gov/study/{nct_id}"

                sources.append(EvidenceSource(
                    source_type="CLINICAL_TRIALS_GOV",
                    identifier=nct_id,
                    title=title,
                    url=url_link,
                    authors=lead_sponsor or "ClinicalTrials.gov Registered Investigator",
                    year=status_mod.get("startDateStruct", {}).get("date", "").split(" ")[0],
                    journal_or_registry="ClinicalTrials.gov",
                    study_design=study_design,
                    sample_size=sample_size,
                    study_status=overall_status,
                    is_human_study=True,
                    key_outcome=f"Status: {overall_status} (Target Enrollment: {sample_size or 'N/A'})"
                ))

            return sources
        except Exception:
            return []
