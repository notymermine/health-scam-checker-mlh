"""Teammate 03: conservative identity and US regulatory record checks (Python 3.12)."""
from __future__ import annotations

import json
import re
from datetime import datetime, timezone, date
from typing import Callable, Protocol
from urllib.request import urlopen, Request
from urllib.parse import urlencode
from urllib.error import HTTPError


def now():
    return datetime.now(timezone.utc).isoformat()


def normalize(value):
    return re.sub(r"\s+", " ", str(value).strip()).casefold()


def fetch_json(url):
    try:
        with urlopen(Request(url, headers={"User-Agent": "HealthClaimChecker/0.1"}), timeout=12) as response:
            return json.load(response)
    except HTTPError as error:
        if error.code == 404 and url.startswith("https://api.fda.gov/"):
            body = json.loads(error.read())
            if body.get("error", {}).get("code") == "NOT_FOUND":
                return {"results": []}
        raise


def reference(source, url, excerpt):
    return dict(sourceId=source, sourceUrl=url, excerpt=excerpt, retrievedAt=now())


def finding(status, summary, evidence=None, limitations=None, **details):
    # Extra metadata is inside details, leaving the four shared fields intact.
    return dict(status=status, summary=summary, evidence=evidence or [],
                limitations=limitations or [], details=details)


class LicenseAdapter(Protocol):
    """Configured by integrator for a specific authoritative state board.

    Return records with licenseNumber, state, fullName, status, expiresOn,
    sourceUrl, retrievedAt. Do not feed unverified scraped/user-entered records.
    status: active | expired | suspended | revoked | unknown.
    """
    def lookup(self, state: str, license_number: str) -> list[dict]: ...


class JurisdictionAdapter(Protocol):
    jurisdiction: str
    def check_product(self, query: dict) -> dict: ...


class Verifier:
    jurisdiction = "US"

    def __init__(self, fetch: Callable = fetch_json, license_adapter: LicenseAdapter | None = None):
        self.fetch = fetch
        self.license_adapter = license_adapter

    def promoter(self, *, first_name="", last_name="", npi="", state="", license_number=""):
        base = ["NPI enrollment does not prove current licensure or identity of a person in media.",
                "Credentials do not establish truthfulness of advertised claims."]
        if not (npi or (first_name.strip() and last_name.strip())):
            return finding("not_verified", "Provide an NPI or both first and last names.", limitations=base, jurisdiction="US")
        if npi and not re.fullmatch(r"\d{10}", npi):
            raise ValueError("NPI must contain 10 digits")
        params = {"version": "2.1", "enumeration_type": "NPI-1", "limit": 200}
        params.update({"number": npi} if npi else {"first_name": first_name, "last_name": last_name})
        if state:
            params["state"] = state.upper()
        url = "https://npiregistry.cms.hhs.gov/api/?" + urlencode(params)
        try:
            data = self.fetch(url)
            if data.get("Errors") or not isinstance(data.get("results"), list):
                raise ValueError("Invalid NPI response")
            candidates = [r for r in data["results"] if r.get("enumeration_type") == "NPI-1"
                          and (not npi or str(r.get("number")) == npi)
                          and (not first_name or normalize(r.get("basic", {}).get("first_name")) == normalize(first_name))
                          and (not last_name or normalize(r.get("basic", {}).get("last_name")) == normalize(last_name))]
        except Exception:
            return finding("not_verified", "NPI lookup unavailable.", limitations=base, jurisdiction="US", matchingUncertainty="unavailable")
        evidence = [reference("CMS-NPPES", url, f"{len(candidates)} exact candidate record(s) returned.")]
        if len(candidates) != 1 or len(data["results"]) >= 200:
            return finding("not_verified", "No unique physician record established.", evidence, base,
                           jurisdiction="US", matchingUncertainty="ambiguous" if candidates else "no_match")
        person = candidates[0]
        if person.get("basic", {}).get("status") != "A":
            return finding("not_verified", "NPI record is not active.", evidence, base, jurisdiction="US")
        if not (self.license_adapter and state and license_number):
            return finding("not_verified", "NPI record matched; current state licensure remains unverified.", evidence,
                           base + ["An authoritative state-board adapter, state, and license number are required."],
                           jurisdiction="US", npi=str(person["number"]), matchingUncertainty="record_only")
        try:
            records = self.license_adapter.lookup(state.upper(), license_number)
            expected = normalize(f"{person['basic']['first_name']} {person['basic']['last_name']}")
            matches = [r for r in records if r.get("state", "").upper() == state.upper()
                       and normalize(r.get("licenseNumber")) == normalize(license_number)
                       and normalize(r.get("fullName")) == expected
                       and str(r.get("sourceUrl", "")).startswith("https://") and r.get("retrievedAt")]
            if len(matches) != 1:
                raise ValueError("No unique board record")
            record = matches[0]
            evidence.append(dict(sourceId="state-medical-board", sourceUrl=record["sourceUrl"],
                                 excerpt=f"License {license_number}: {record['status']}", retrievedAt=record["retrievedAt"]))
            status = record["status"]
            if record.get("expiresOn") and date.fromisoformat(record["expiresOn"]) < date.today():
                status = "expired"
            if status in ("expired", "revoked", "suspended"):
                return finding("concern", f"Matched state license is {status}.", evidence, base, jurisdiction="US")
            return finding("verified" if status == "active" else "not_verified",
                           "State-board record matched; reported license status: " + status,
                           evidence, base + ["Board records can lag; media identity is not authenticated."], jurisdiction="US")
        except Exception:
            return finding("not_verified", "NPI matched; authoritative license verification unavailable or ambiguous.", evidence, base, jurisdiction="US")

    def check_product(self, query):
        name = query.get("productName", "").strip()
        limits = ["Record matching does not verify a physical product, advertised indication, or patient safety.",
                  "Missing records do not establish fraud; dataset coverage and freshness are limited."]
        if not name:
            return finding("not_verified", "Product name required.", limitations=limits, jurisdiction="US", classification="unknown")
        # Restrict search input rather than allowing arbitrary openFDA query syntax.
        if not re.fullmatch(r"[\w .+()/'%-]{1,160}", name):
            raise ValueError("Unsupported product name characters")
        evidence, ndc, approvals, failures = [], [], [], []
        for endpoint, field in (("ndc", "brand_name"), ("drugsfda", "products.brand_name")):
            url = f"https://api.fda.gov/drug/{endpoint}.json?" + urlencode({"search": f'{field}:"{name}"', "limit": 100})
            try:
                data = self.fetch(url)
                if not isinstance(data.get("results"), list):
                    raise ValueError("Invalid FDA response")
                evidence.append(reference("openFDA-" + endpoint, url, f"Retrieved {len(data['results'])} candidate records."))
                if data.get("meta", {}).get("results", {}).get("total", 0) > 100:
                    failures.append("Results truncated; narrow product identity.")
                if endpoint == "ndc":
                    ndc = [r for r in data["results"] if normalize(r.get("brand_name")) == normalize(name)
                           and (not query.get("productNdc") or r.get("product_ndc") == query["productNdc"])
                           and (not query.get("manufacturer") or normalize(query["manufacturer"]) in [normalize(x) for x in [r.get("labeler_name", "")]])]
                else:
                    for r in data["results"]:
                        if query.get("manufacturer") and normalize(r.get("sponsor_name")) != normalize(query["manufacturer"]):
                            continue
                        if query.get("applicationNumber") and r.get("application_number") != query["applicationNumber"]:
                            continue
                        for p in r.get("products", []):
                            if normalize(p.get("brand_name")) == normalize(name):
                                approvals.append({**p, "application_number": r.get("application_number")})
            except Exception:
                failures.append(endpoint + " lookup unavailable")
        classes = set()
        for r in ndc:
            category = r.get("marketing_category", "").upper()
            if category.startswith("OTC MONOGRAPH"):
                classes.add("otc_monograph")
            elif category.startswith("UNAPPROVED"):
                classes.add("unapproved_product")
        for p in approvals:
            if p.get("marketing_status") == "Prescription":
                classes.add("prescription_drug")
            elif p.get("marketing_status") == "Over-the-counter":
                classes.add("otc_approved_drug")
        if query.get("declaredCategory") == "dietary_supplement":
            classes.add("dietary_supplement")
            limits.append("Supplement category is caller-declared, not independently verified; supplements generally lack FDA premarket approval.")
        identities = {(r.get("application_number"), r.get("product_number")) for r in approvals}
        ambiguous = len(classes) > 1 or len(identities) > 1 or len(ndc) > 1
        classification = next(iter(classes)) if len(classes) == 1 and not ambiguous else "unknown"
        status, summary = "not_verified", "Product authorization was not uniquely established."
        if ambiguous:
            summary = "Conflicting or multiple product records; supply manufacturer, application number, or product NDC."
        elif classification == "dietary_supplement":
            status, summary = "not_applicable", "FDA drug approval is not the standard premarket pathway for dietary supplements."
        elif classification == "unapproved_product":
            status, summary = "concern", "Matched FDA listing reports an unapproved marketing category."
        elif classification == "otc_monograph":
            summary = "Listing reports an OTC monograph pathway; compliance has not been verified."
        elif classification in ("prescription_drug", "otc_approved_drug"):
            status, summary = "verified", "Unique matching product record found in Drugs@FDA."
        if failures:
            status, summary = "not_verified", "Verification incomplete: " + "; ".join(failures)
        return finding(status, summary, evidence, limits + failures,
                       jurisdiction="US", classification=classification,
                       matchingUncertainty="ambiguous" if ambiguous else "record_only",
                       applicationNumbers=sorted({p["application_number"] for p in approvals if p.get("application_number")}))


def check_jurisdiction(query, jurisdiction="US", adapters=None):
    adapter = (adapters or {}).get(jurisdiction)
    if adapter is None:
        return finding("not_verified", "No national regulatory adapter configured.",
                       limitations=["WHO does not supersede national regulatory authorities."],
                       jurisdiction=jurisdiction, classification="unknown")
    return adapter.check_product(query)

