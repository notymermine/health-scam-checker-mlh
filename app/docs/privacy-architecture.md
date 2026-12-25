# Privacy architecture (connected app)

Status: implemented controls are marked [built]; intended controls for future
phases are marked [planned]. Nothing here is a compliance certification or a
legal determination.

## Data flow

```
screen / photo / audio / pasted text
        │  (on-device capture component, mock adapters in this demo:
        │   media is not actually read; badge shows adapter mode)
        ▼
claim text extracted on device
        │  [built] REVIEW STEP: user sees the exact text payload,
        │  best-effort identifier warnings, edit/redact/remove controls;
        │  nothing leaves the device until the user sends
        ▼
POST /api/verify  (claim text only - this app has no upload path for raw
        │          screens/photos/audio; its media proxy routes are disabled
        │          in this deployment and refuse without server-side
        │          credentials. A future enabled media path would need its
        │          own consent and review terms)
        ▼
server appraisal chain
        │  [built] the app's own code does not intentionally store or log
        │  submitted text (no request-body logging, no disk writes; API
        │  responses are cache-control: no-store). QUALIFIED: hosting or
        │  network infrastructure outside the app's own code may keep
        │  standard logs; no claim is made about infrastructure retention.
        │  [built] response meta carries an identifier-screen transparency
        │  flag (pattern kinds only, never matched values)
        ▼
findings UI (the app stores no scan history)
```

## Screen-capture privacy controls [built]

1. Explicit consent gate before any capture control unlocks; the notice
   states what leaves the device and the synthetic-patients-only rule.
2. Narrow payload: only reviewed claim text is transmitted. The architecture
   has no upload path for raw captures.
3. Review-and-redact before transmission (`src/ReviewSend.tsx`), powered by a
   best-effort identifier screen (`shared/phi_screen.mjs`, single
   implementation shared by client and server so they cannot drift).
4. No raw retention by default: no logging of submitted text, no disk writes,
   `cache-control: no-store` on API responses.

## Identifier screen: risk tiers and fail-closed enforcement [built]

The pattern set is split into two tiers:

- CONTACT (phone, email): legitimate in marketing ads. These warn at the
  review step and flag in scan meta; the claim is still checked.
- PATIENT (SSN, MRN, date of birth): no legitimate place in a marketing
  claim. These FAIL CLOSED on both sides: the review step disables sending
  until the text is removed or redacted, and the server independently
  rejects any request containing them (400), regardless of client behavior,
  until an authorized safe flow for patient data exists.

Honest scope: the patterns are inspired by HIPAA Safe Harbor identifier
categories (45 CFR 164.514(b)(2)) but a pattern screen is NOT
de-identification: absence of a match does not prove text is clean, and
redacting matches does not make data de-identified.

## "Aggregated PHI" and de-identification [planned gate, built module]

Aggregation is not de-identification. Under HIPAA, de-identification requires
Expert Determination (45 CFR 164.514(b)(1)) or Safe Harbor removal of 18
identifier categories (45 CFR 164.514(b)(2)); small cohorts can re-identify
individuals even with direct identifiers removed.

`shared/aggregation_guard.mjs` is ONE necessary screen for any future
population-level statistic, not a sufficient control: it refuses
subject-level inputs carrying direct identifier patterns and suppresses
cohorts below a minimum cell size (demo default 5; a policy choice - CMS
public-use files, for example, suppress cells below 11). It does NOT
protect against differencing attacks, auxiliary-information linkage, or
arbitrary statistic shapes, and passing the guard would not make any
output de-identified. This demo has no real subject-level data, and real
records in any future aggregation feature would still require their own
legal basis, agreements, and de-identification analysis first.

## Sources (verified 2026-11-07)

- HHS, Guidance Regarding Methods for De-identification of PHI:
  https://www.hhs.gov/hipaa/for-professionals/privacy/special-topics/de-identification/index.html
- 45 CFR 164.514 (de-identification standard, Safe Harbor, Expert
  Determination): https://www.ecfr.gov/current/title-45/subtitle-A/subchapter-C/part-164/subpart-E/section-164.514
- FTC Health Breach Notification Rule, 16 CFR Part 318:
  https://www.ecfr.gov/current/title-16/chapter-I/subchapter-C/part-318
