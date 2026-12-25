"""JSON stdin/stdout harness around modules/regulatory_identity (Agent 03).

Request:  {"action": "check_product"|"promoter", "query"/"fields": {...},
           "mode": "live"|"fixture"|"disabled"}
- live:     real CMS NPPES / openFDA lookups (server env LIVE_LOOKUPS=1 only).
- fixture:  deterministic canned responses, for offline demos and tests.
- disabled: every fetch raises; the Verifier degrades to not_verified.
Response: the finding dict, unchanged from the module.
"""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'modules' / 'regulatory_identity'))
from regulatory_identity import Verifier  # noqa: E402

FIXTURE_NDC = {"results": [{"brand_name": "DemoCure", "product_ndc": "00000-000",
                            "labeler_name": "Demo Labs", "marketing_category": "UNAPPROVED DRUG"}],
               "meta": {"results": {"total": 1}}}
FIXTURE_DRUGSFDA = {"results": []}
FIXTURE_NPPES = {"results": [{"enumeration_type": "NPI-1", "number": "1234567893",
                              "basic": {"first_name": "Jane", "last_name": "Doe", "status": "A"}}]}


def fixture_fetch(url):
    if "npiregistry.cms.hhs.gov" in url:
        return FIXTURE_NPPES
    if "/drug/ndc.json" in url:
        return FIXTURE_NDC
    if "/drug/drugsfda.json" in url:
        return FIXTURE_DRUGSFDA
    raise ValueError("fixture fetch: unexpected URL " + url)


def disabled_fetch(url):
    raise RuntimeError("live lookups disabled in this deployment mode")


def main():
    request = json.load(sys.stdin)
    mode = request.get("mode", "disabled")
    if mode not in ("live", "fixture", "disabled"):
        raise ValueError("unknown mode " + mode)
    fetch = {"live": None, "fixture": fixture_fetch, "disabled": disabled_fetch}[mode]
    verifier = Verifier(**({} if fetch is None else {"fetch": fetch}))
    if request["action"] == "check_product":
        result = verifier.check_product(request["query"])
    elif request["action"] == "promoter":
        result = verifier.promoter(**request["fields"])
    else:
        raise ValueError("unknown action " + request["action"])
    json.dump(result, sys.stdout)


if __name__ == "__main__":
    main()
