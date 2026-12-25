# Scope and engineering controls — qualified implementation note

The current product is an objective drug-claim checker with exactly three checks:

1. Maker/producer credibility.
2. Complaints/recalls.
3. Clinical-trial methodology appraisal.

This change is restricted to the medical evidence module, which serves check 3.
It does not implement or alter the other checks. Its inputs are drug claims,
public literature/registry records and reviewer-curated source excerpts. It has
no individual-record ingestion, personalized context, treatment recommendation
or buy/no-buy output. Drug-label interaction functionality is not part of trial
methodology appraisal and has been removed rather than presented as another check.

This document describes implemented behavior only. It is not legal advice, a
regulatory classification, a security certification or a compliance determination.
No clinical validation or medical-purpose approval is asserted. The operator's
previous design reference has been adapted to the reduced scope; its earlier
individual-context analysis is not an implemented product feature.

## Evidence and appraisal

Public PubMed/ClinicalTrials.gov retrieval retains source references, retrieval
times and limitations. Claim matching requires curated, quoted evidence for all
six dimensions and an observed result. Unsupported efficacy conclusions remain
`insufficient_evidence`; a sourced contradictory result remains `concern` without
majority voting. The Garg 2005 methods instrument remains reviewer-led, applies
only to prospective controlled trials and distinguishes unknown from zero. Its
CDSS origin and uncertainty when adapted to other intervention studies remain
explicit. Reporting quality and bias are separate from its numeric score.

The shared `CheckFinding` contract is unchanged. This module populates only the
clinical-evidence finding. Other modules' contract fields and implementations
are not changed by this work.

## Remote and local transport enforcement

`src/medical/http.ts` requires HTTPS at each remote source's fixed origin and
rejects credentials embedded in URLs, fragments, cross-source requests,
redirects and TLS-disable configuration. Requests are GET-only and omit ambient
cookies/credentials. Explicit bearer configuration is scoped to one source and
exact origin; it is not read from shared environment credentials. Exceptions
are sanitized instead of including response content, query terms or tokens.

The generic `local-evidence` transport requires explicit local-dev configuration
and a literal loopback origin (127.0.0.1 or ::1). HTTPS requires an operator CA
bundle and retains certificate/hostname verification. Plain HTTP requires the
additional explicit `allowHttp: true` opt-in and is never permitted remotely.
There is no domain-specific record connector. Injected transports are trusted
in-process code and must preserve the same policy; this is not isolation from
malicious application code.

## Hash-bound fixture provenance

The remaining API-shape fixtures are explicitly marked `synthetic_test` in
`test/fixtures/provenance.json`, with a source URL, source identity and SHA-256
for every file. The loader checks the top-level and per-file markers, manifest
creation timestamp, allowed HTTPS source and matching bytes before returning
text. Unregistered names and path traversal are rejected. Disk-backed retrieval
tests use this loader. The manifest date is not a claimed live retrieval time.

These fixtures are handcrafted test material, not evidence to display as a
real study result. Hashes establish integrity relative to reviewed repository
metadata, not authenticity against an author who can change the manifest too.
There is no content-based detector purporting to identify private records.

## Payload-minimized audit metadata

Audit events have exactly six fields: event type, UTC timestamp, an opaque
rotating session reference, resource class, outcome and host class. Only fixed
resource/outcome/host enums enter the event API; extra keys or arguments throw.
Payloads, identifying fields, resource IDs, source URLs/query strings, tokens
and fixture text have no event fields. Timestamp/session values are generated
by the logger, not supplied as per-event identifiers.

Default retention is five minutes, reference rotation one minute and capacity
256 events. Retention/rotation/capacity are configurable, with a one-hour
retention cap. Expired events are pruned on reads/writes and by an unreferenced
timer (up to one-second cleanup granularity); capacity eviction and disposal
also remove events. There is no persistent sink or export endpoint.

**Audit storage is in-process memory with no authentication layer.** Trusted
same-process code can read the buffer. Deployers must restrict process/debug
access. Even minimal metadata can re-identify through timestamps and access
patterns; short retention is risk reduction, not anonymity. This is not a
claim of organizational audit-control compliance.

## Transparent findings

Every medical finding carries a five-entry header at the start of
`limitations[]`: intended use, intended user, inputs used, missing/unresolved
inputs and a plain-language basis. Trial appraisals carry the same header.
The intended user is a researcher/reviewer evaluating public claims and trial
methods; the intended use is research/education, not medical advice or a safety
clearance. Detailed evidence/limitations remain after the header, and missing
evidence continues to abstain. No new `CheckFinding` fields are introduced.

## Verification and limits

Tests cover remote HTTP/URL-credential rejection, explicit loopback HTTP,
IPv6 configuration, native loopback HTTPS with a generated CA and untrusted-CA
rejection, source credential isolation, missing/modified fixture provenance,
audit field/extra-key enforcement, rotation/expiry/capacity and transparency
on unknown/contradictory/applicable/inapplicable output branches. Clinical
negation and methodology regression tests remain. Remote requests are stubbed;
only temporary loopback services are used for transport enforcement tests.

No organizational access controls, contractual assurances, legal determinations,
production monitoring or compliance certification are implemented by these
controls. Intended-use changes, real deployment relationships and organizational
privacy/security obligations require separate human review.
