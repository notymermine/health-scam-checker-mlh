"""Bridge to Agent 03's module (modules/regulatory_identity), used unchanged.

stdin:  {"query": {"productName": ..., "declaredCategory"?: ...}, "mode": "live" | "off"}
stdout: the finding dict from Verifier().check_product(query), as JSON.

mode "off" makes every lookup fail, so the module abstains (not_verified)
without touching the network. promoter() is never called: that check was removed.
"""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "modules" / "regulatory_identity"))

from regulatory_identity import Verifier  # noqa: E402


def offline_fetch(url):
    raise RuntimeError("live lookups are switched off")


def main():
    request = json.load(sys.stdin)
    mode = request.get("mode", "live")
    if mode not in ("live", "off"):
        raise ValueError("unknown mode")
    verifier = Verifier() if mode == "live" else Verifier(fetch=offline_fetch)
    json.dump(verifier.check_product(request["query"]), sys.stdout)


if __name__ == "__main__":
    main()
