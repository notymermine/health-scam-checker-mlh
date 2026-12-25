"""
Check 3: Does the evidence support the claim?
Health Scam Checker

Owned by: Kevin (Medical Evidence & Literature Retrieval)
Evaluates primary scientific literature and clinical trial records using the
KevinLiteratureAgentAdapter.
"""

from typing import Optional
from contracts.finding import Finding
from evidence.kevin_literature_adapter import KevinLiteratureAgentAdapter


class Check3Evidence:
    """Check 3 evaluates whether scientific literature and clinical trials support the claim."""

    def __init__(self, adapter: Optional[KevinLiteratureAgentAdapter] = None):
        # Kevin owns this module; adapter provides the clean integration bridge
        self.adapter = adapter or KevinLiteratureAgentAdapter()

    def evaluate(self, claim_text: str, max_pubmed: int = 4, max_trials: int = 3) -> Finding:
        """
        Accepts raw health advertising claim, searches PubMed & ClinicalTrials.gov,
        and returns the standard frozen Check 3 Finding.
        """
        return self.adapter.retrieve_and_evaluate(
            claim_text=claim_text,
            max_pubmed=max_pubmed,
            max_trials=max_trials
        )
