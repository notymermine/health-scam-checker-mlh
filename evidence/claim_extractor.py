"""
Claim Extractor
Health Scam Checker - Check 3 Evidence Retrieval Pipeline

Extracts structured biomedical entities from advertising claims:
- Ingredients / Compounds / Interventions
- Target Conditions / Indications
- Claimed Outcomes
- Target Populations
- Quantitative assertions
"""

import re
from dataclasses import dataclass, field
from typing import List, Dict, Any


@dataclass
class StructuredClaim:
    raw_claim: str
    ingredients: List[str] = field(default_factory=list)
    conditions: List[str] = field(default_factory=list)
    outcomes: List[str] = field(default_factory=list)
    populations: List[str] = field(default_factory=list)
    assertions: List[str] = field(default_factory=list)
    search_queries: List[str] = field(default_factory=list)


# Mapping of colloquial marketing terms to standardized biomedical search terms
BIOMEDICAL_SYNONYMS = {
    "belly fat": ["visceral fat", "obesity", "adipose tissue", "weight loss"],
    "melts fat": ["weight loss", "lipid metabolism", "adiposity"],
    "burns fat": ["fat oxidation", "thermogenesis", "weight reduction"],
    "brain fog": ["cognitive function", "mental fatigue", "attention"],
    "clears arteries": ["atherosclerosis", "arterial stiffness", "cardiovascular"],
    "gut health": ["gastrointestinal microbiome", "gut microbiota", "digestive"],
    "joint pain": ["osteoarthritis", "arthralgia", "joint stiffness"],
    "skin aging": ["skin elasticity", "dermal collagen", "photoaging"],
    "lowers blood sugar": ["glycemic control", "insulin sensitivity", "glucose metabolism"],
    "kills cancer cells": ["antineoplastic", "cytotoxicity in vitro", "tumor apoptosis"],
}
COMMON_INGREDIENTS = [
    "berberine", "ashwagandha", "curcumin", "turmeric", "resveratrol",
    "coq10", "coenzyme q10", "melatonin", "cbd", "cannabidiol",
    "collagen", "apple cider vinegar", "green tea extract", "echinacea",
    "elderberry", "glucosamine", "chondroitin", "cinnamon", "garcinia cambogia",
    "carnosine", "glutathione", "quercetin", "magnesium", "zinc", "vitamin d",
    "vitamin c", "omega-3", "fish oil", "probiotics", "creatine", "ginkgo biloba",
    "st johns wort", "saw palmetto", "lion's mane", "reishi", "cordyceps"
]

COMMON_CONDITIONS = [
    "weight loss", "obesity", "overweight", "belly fat", "diabetes",
    "type 2 diabetes", "prediabetes", "insulin resistance", "hypertension",
    "high blood pressure", "cholesterol", "cardiovascular disease", "arthritis",
    "joint pain", "inflammation", "cancer", "alzheimer", "dementia",
    "memory loss", "brain fog", "anxiety", "depression", "insomnia",
    "sleep apnea", "fatigue", "hair loss", "skin aging", "wrinkles",
    "neuropathy", "erectile dysfunction", "gut health", "ibs"
]

COMMON_OUTCOMES = [
    "melts fat", "burns fat", "rapid weight loss", "reverses aging",
    "cures diabetes", "lowers blood sugar", "clears arteries", "boosts immunity",
    "stops pain", "regrows hair", "boosts metabolism", "kills cancer cells",
    "eliminates toxins", "restores memory", "improves insulin sensitivity"
]

POPULATION_PATTERNS = [
    (r"\b(women|men|children|seniors|elderly|adults|athletes|teens)\b", 1),
    (r"\b(over [0-9]{2}|under [0-9]{2}|postmenopausal|pregnant)\b", 1)
]


class ClaimExtractor:
    """Extracts key biomedical assertions from advertising text."""

    def __init__(self):
        self.ingredients_vocab = COMMON_INGREDIENTS
        self.conditions_vocab = COMMON_CONDITIONS
        self.outcomes_vocab = COMMON_OUTCOMES

    def extract(self, claim_text: str) -> StructuredClaim:
        cleaned_text = claim_text.strip()
        lower_text = cleaned_text.lower()

        # 1. Identify Ingredients
        found_ingredients = []
        for ing in self.ingredients_vocab:
            if re.search(r"\b" + re.escape(ing) + r"\b", lower_text):
                found_ingredients.append(ing)

        # 2. Identify Target Conditions
        found_conditions = []
        for cond in self.conditions_vocab:
            if re.search(r"\b" + re.escape(cond) + r"\b", lower_text):
                found_conditions.append(cond)

        # 3. Identify Claimed Outcomes
        found_outcomes = []
        for out in self.outcomes_vocab:
            if re.search(r"\b" + re.escape(out) + r"\b", lower_text):
                found_outcomes.append(out)

        # If specific outcome phrases not found, deduce from action verbs
        if not found_outcomes:
            action_verbs = ["cure", "heal", "treat", "reverse", "burn", "melt", "lower", "boost", "prevent"]
            for v in action_verbs:
                matches = re.findall(rf"\b({v}\w*\s+[a-z\s]+?)(?:,|\.|\band\b|$)", lower_text)
                for m in matches:
                    found_outcomes.append(m.strip()[:40])

        # 4. Identify Populations
        found_populations = []
        for pattern, _ in POPULATION_PATTERNS:
            matches = re.findall(pattern, lower_text)
            for m in matches:
                if m not in found_populations:
                    found_populations.append(m)
        if not found_populations:
            found_populations.append("general adult population")

        # 5. Extract Assertions (superlatives, timeframes, claims of miraculous cures)
        assertions = []
        rapid_timeframes = re.findall(r"\b(?:in|within)\s+\d+\s+(?:days|weeks|hours|months)\b", lower_text)
        if rapid_timeframes:
            assertions.extend(rapid_timeframes)
        if re.search(r"\b(natural\s+\w+|miracle|guaranteed|cure-all|100%|revolutionary)\b", lower_text):
            assertions.extend(re.findall(r"\b(natural\s+\w+|miracle|guaranteed|cure-all|revolutionary)\b", lower_text))

        # No fallback that guesses an ingredient from prominent nouns: brand or
        # product names (e.g. "Ferris Wheel") are NOT biomedical entities, and
        # searching them as compounds returns irrelevant literature. When no
        # known ingredient matches, ingredients stays empty and queries are
        # built from conditions/outcomes only; when nothing matches at all, no
        # queries are emitted and the adapter abstains honestly.
        pass

        # 6. Generate Targeted Search Queries
        search_queries = self._build_queries(found_ingredients, found_conditions, found_outcomes)

        return StructuredClaim(
            raw_claim=cleaned_text,
            ingredients=found_ingredients,
            conditions=found_conditions,
            outcomes=found_outcomes,
            populations=found_populations,
            assertions=assertions,
            search_queries=search_queries
        )

    def _build_queries(self, ingredients: List[str], conditions: List[str], outcomes: List[str]) -> List[str]:
        queries = []
        primary_ing = ingredients[0] if ingredients else ""
        primary_cond = conditions[0] if conditions else (outcomes[0] if outcomes else "")

        # Look up biomedical synonyms for marketing phrases
        synonyms = BIOMEDICAL_SYNONYMS.get(primary_cond.lower(), [])

        if primary_ing and synonyms:
            syn_clause = " OR ".join(synonyms[:3])
            queries.append(f"{primary_ing} AND ({syn_clause})")
            queries.append(f"{primary_ing} {synonyms[0]} randomized controlled trial")
        elif primary_ing and primary_cond:
            queries.append(f"{primary_ing} AND {primary_cond}")
            queries.append(f"{primary_ing} {primary_cond} randomized controlled trial")

        if primary_ing:
            queries.append(f"{primary_ing} clinical trial")
            queries.append(primary_ing)
        elif primary_cond and synonyms:
            syn_clause = " OR ".join(synonyms[:3])
            queries.append(f"({syn_clause}) dietary supplement clinical trial")
            queries.append(f"{synonyms[0]} supplement randomized controlled trial")
        elif primary_cond:
            queries.append(f"{primary_cond} dietary supplement clinical trial")
            queries.append(f"{primary_cond} supplement randomized controlled trial")
        # else: zero queries. A generic catch-all term would retrieve
        # irrelevant papers and dress them up as evidence; abstain instead.

        return queries
