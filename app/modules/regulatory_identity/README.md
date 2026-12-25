# Teammate 03 — Identity and regulatory verification

Standalone Python 3.12 module; standard library only. This module is isolated under `modules/regulatory_identity/`; no other team's implementation is modified. `contracts.d.ts` reproduces the supplied shared contract and adds optional module-specific metadata through an extended type.

## Integration

```python
import json
from regulatory_identity import Verifier, check_jurisdiction

us = Verifier()
promoter_check = us.promoter(first_name="Jane", last_name="Doe", state="CA")
regulatory_check = us.check_product({"productName": "Example"})
# Attach these JSON-serializable dictionaries as promoterCheck and regulatoryCheck.
print(json.dumps(regulatory_check))
# For country-specific dispatch:
result = check_jurisdiction({"productName": "Example"}, "US", {"US": us})
```

Run blocking network lookups in a backend worker, not a UI event loop. No API credentials are required. Configure rate limiting, authentication, deployment privacy policy, and caching in the host service. Names are sent to CMS; product queries are sent to FDA. Nothing is persisted by this module. Do not include patient data in these queries.

Product query fields: `productName` (required), `manufacturer`, `applicationNumber`, `productNdc`, `declaredCategory` (only `dietary_supplement` is currently recognized). Manufacturer must match the NDC labeler / Drugs@FDA sponsor exactly after normalization. This deliberately abstains when those entities differ. NDC filters NDC results, application number filters approval results; neither identifier authenticates a physical package. Ingredients, strength, route, formulation, and advertised indication are not matched. Supply more identity context through future adapters rather than relaxing matches.

`promoter` accepts `npi` or `first_name` plus `last_name`, optionally `state` and `license_number`. Names must match exactly after whitespace/case normalization. Middle-name or credential variations may require manual review. A unique active NPI remains `not_verified` until an authoritative board record is matched. This checks individual NPI records, not organizations, and does not establish that someone in a video is the record holder or that their specialty supports a claim.

## State boards and other countries

Implement `LicenseAdapter.lookup(state, license_number)` against an authorized authoritative board source, then pass `license_adapter=...` to `Verifier`. Its documented record fields are in the protocol. Only register adapters you trust; this module does not authenticate arbitrary adapter URLs. No production board connector is bundled: access methods differ by state and may require manual verification. Without a connector, licensure explicitly remains unverified. Test board records are fictional fixtures, not live evidence.

Implement `JurisdictionAdapter.check_product(query)` for other countries and register it under the country's code. No WHO fallback or cross-country approval inference is performed. An unknown country abstains.

## Interpretation and limitations

- `verified` means a unique matching record was found within this check's scope, never product safety or confirmation of an advertised use.
- An NDC listing is not approval. Monograph listing categories do not establish compliance. Unapproved classification requires a positive listing category, not a failed search.
- Supplement classification is explicitly caller-declared, not independently verified. FDA drug approval is generally not its premarket pathway.
- Multiple matching strengths/products or conflicting records abstain. Lookups are capped; truncation, API errors, and partial outages prevent verification. Negative results are not proof of fraud.
- All source requests carry timestamps and provenance. No retry, persistent cache, clinical recommendation, fraud score, recall screening, or media identity authentication is implemented.
- Current and historical marketing status is not an assessment of recalls, withdrawals, approval supplements, or present availability. Review original records before operational reliance.

## Validation

From this folder: `python -m unittest -v`. Tests use injected transport and fictional records, requiring no network. Live end-to-end service access and state-board access have not been validated.

## Official sources used

- CMS NPI API: https://npiregistry.cms.hhs.gov/api-page
- openFDA Drugs@FDA: https://open.fda.gov/apis/drug/drugsfda/
- openFDA NDC (including its non-approval disclaimer): https://open.fda.gov/apis/drug/ndc/
- FDA OTC monograph pathway: https://www.fda.gov/drugs/otc-drug-review-process-otc-drug-monographs
- FDA supplement guidance: https://www.fda.gov/consumers/consumer-updates/fda-101-dietary-supplements

