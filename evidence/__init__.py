"""Evidence Package (Kevin's Module)"""
from .claim_extractor import ClaimExtractor, StructuredClaim
from .pubmed_client import PubMedClient
from .clinicaltrials_client import ClinicalTrialsClient
from .quality_assessor import QualityAssessor
from .claim_evaluator import ClaimEvaluator
from .kevin_literature_adapter import KevinLiteratureAgentAdapter, KevinAgentComplianceAssessment

__all__ = [
    "ClaimExtractor",
    "StructuredClaim",
    "PubMedClient",
    "ClinicalTrialsClient",
    "QualityAssessor",
    "ClaimEvaluator",
    "KevinLiteratureAgentAdapter",
    "KevinAgentComplianceAssessment",
]
