"""
Free PubMed Client using NCBI E-utilities
Health Scam Checker - Check 3

Endpoints used:
- esearch.fcgi: Search PubMed database for matching article IDs (PMIDs)
- esummary.fcgi: Retrieve article metadata (title, journal, pubdate, pubtype)
- efetch.fcgi: Retrieve abstracts

Complies with NCBI usage guidelines:
- Free access, no API key required for <= 3 requests/sec
- User-Agent header and standard rate throttling
"""

import json
import time
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from typing import List, Dict, Any, Optional

from contracts.finding import EvidenceSource, MethodologyQuality

NCBI_BASE_URL = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils"
USER_AGENT = "HealthScamChecker-EvidenceRetrieval/1.0 (Hackathon Verification; contact: verify@healthscamchecker.org)"


class PubMedClient:
    """Interacts with NCBI E-utilities to retrieve peer-reviewed medical studies."""

    def __init__(self, api_key: Optional[str] = None, min_delay_sec: float = 0.35):
        self.api_key = api_key
        self.min_delay_sec = min_delay_sec
        self._last_request_time = 0.0

    def _throttle(self):
        now = time.time()
        elapsed = now - self._last_request_time
        if elapsed < self.min_delay_sec:
            time.sleep(self.min_delay_sec - elapsed)
        self._last_request_time = time.time()

    def _http_get(self, url: str) -> str:
        self._throttle()
        req = urllib.request.Request(
            url,
            headers={"User-Agent": USER_AGENT}
        )
        with urllib.request.urlopen(req, timeout=12) as response:
            return response.read().decode("utf-8")

    def search_pmids(self, query: str, max_results: int = 5) -> List[str]:
        """Search PubMed and return a list of PMIDs."""
        params = {
            "db": "pubmed",
            "term": query,
            "retmode": "json",
            "retmax": str(max_results),
            "sort": "relevance"
        }
        if self.api_key:
            params["api_key"] = self.api_key

        url = f"{NCBI_BASE_URL}/esearch.fcgi?{urllib.parse.urlencode(params)}"
        try:
            raw_json = self._http_get(url)
            data = json.loads(raw_json)
            id_list = data.get("esearchresult", {}).get("idlist", [])
            return id_list
        except Exception as e:
            # Resilient error handling: return empty list on failure
            return []

    def fetch_summaries(self, pmids: List[str]) -> List[EvidenceSource]:
        """Retrieve study metadata for a list of PMIDs."""
        if not pmids:
            return []

        params = {
            "db": "pubmed",
            "id": ",".join(pmids),
            "retmode": "json"
        }
        if self.api_key:
            params["api_key"] = self.api_key

        url = f"{NCBI_BASE_URL}/esummary.fcgi?{urllib.parse.urlencode(params)}"
        sources: List[EvidenceSource] = []

        try:
            raw_json = self._http_get(url)
            data = json.loads(raw_json).get("result", {})

            for pmid in pmids:
                item = data.get(pmid)
                if not item or not isinstance(item, dict):
                    continue

                title = item.get("title", "").strip()
                if title.endswith("."):
                    title = title[:-1]

                authors_list = [a.get("name", "") for a in item.get("authors", []) if "name" in a]
                authors_str = ", ".join(authors_list[:3])
                if len(authors_list) > 3:
                    authors_str += " et al."

                pubdate = item.get("pubdate", "")
                year = pubdate.split(" ")[0] if pubdate else ""
                journal = item.get("source", "") or item.get("fulljournalname", "")

                pubtypes = item.get("pubtype", [])
                study_design, is_human = self._classify_study_design(title, pubtypes)

                url_link = f"https://pubmed.ncbi.nlm.nih.gov/{pmid}/"

                sources.append(EvidenceSource(
                    source_type="PUBMED",
                    identifier=pmid,
                    title=title,
                    url=url_link,
                    authors=authors_str,
                    year=year,
                    journal_or_registry=journal,
                    study_design=study_design,
                    study_status="Published",
                    is_human_study=is_human,
                    key_outcome=f"Published in {journal} ({year})"
                ))

            return sources
        except Exception:
            return []

    def fetch_abstract(self, pmid: str) -> str:
        """Fetch abstract text for in-depth claim outcome evaluation."""
        params = {
            "db": "pubmed",
            "id": pmid,
            "retmode": "xml"
        }
        if self.api_key:
            params["api_key"] = self.api_key

        url = f"{NCBI_BASE_URL}/efetch.fcgi?{urllib.parse.urlencode(params)}"
        try:
            raw_xml = self._http_get(url)
            root = ET.fromstring(raw_xml)
            abstract_texts = root.findall(".//AbstractText")
            if abstract_texts:
                return " ".join([elem.text or "" for elem in abstract_texts])
            return ""
        except Exception:
            return ""

    def _classify_study_design(self, title: str, pubtypes: List[str]) -> (str, bool):
        """Classify study design and determine whether it's human clinical evidence."""
        pubtypes_lower = [p.lower() for p in pubtypes]
        title_lower = title.lower()

        # Check for preclinical indicators
        is_preclinical = any(w in title_lower for w in [
            "in mice", "in rats", "murine", "rodent", "in vitro", "cell culture",
            "isolated hepatocytes", "c. elegans", "animal model", "ex vivo"
        ])

        if "systematic review" in pubtypes_lower or "systematic review" in title_lower:
            return "Systematic Review", not is_preclinical
        if "meta-analysis" in pubtypes_lower or "meta-analysis" in title_lower:
            return "Meta-Analysis", not is_preclinical
        if "randomized controlled trial" in pubtypes_lower or "randomized" in title_lower:
            return "Randomized Controlled Trial", not is_preclinical
        if "clinical trial" in pubtypes_lower or "clinical trial" in title_lower:
            return "Clinical Trial", not is_preclinical
        if is_preclinical:
            return "Preclinical Laboratory/Animal Study", False
        if "review" in pubtypes_lower:
            return "Narrative Review", True
        return "Observational / Journal Article", not is_preclinical
