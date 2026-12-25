// Aggregation guard: the gate any future population-level ("aggregated")
// statistic over subject-level records must pass before it is emitted.
//
// WHY THIS EXISTS: "aggregated PHI" is not automatically de-identified data.
// Under HIPAA, de-identification requires either Expert Determination
// (45 CFR 164.514(b)(1)) or the Safe Harbor removal of 18 identifier
// categories (45 CFR 164.514(b)(2)); small cohorts can re-identify
// individuals even with direct identifiers removed. Aggregation is a
// disclosure control layered ON TOP of lawful, minimized inputs, never a
// substitute for them. See HHS de-identification guidance:
// https://www.hhs.gov/hipaa/for-professionals/privacy/special-topics/de-identification/index.html
//
// This module enforces two mechanical rules:
//   1. Input screen: subject-level records containing common direct
//      identifier patterns are refused outright (see phi_screen.mjs scope
//      note: best-effort, not de-identification).
//   2. Small-cell suppression: cohorts below minCohort are suppressed.
//      The threshold is a policy choice, not a legal safe harbor; the demo
//      default is 5 and operators should raise it (CMS public-use files,
//      for example, suppress cells below 11) for any real deployment.
//
// It does NOT ingest real patient records: this demo has none, and passing
// real subject-level PHI through here would still require its own legal
// basis, agreements, and de-identification analysis first.

import { screenText } from './phi_screen.mjs';

export const DEFAULT_MIN_COHORT = 5;

// guardAggregate(records, { minCohort }) ->
//   { ok: true, cohortSize }
//   | { ok: false, reason, kinds? }
// records: array of subject-level objects; string fields are screened.
export function guardAggregate(records, { minCohort = DEFAULT_MIN_COHORT } = {}) {
  const n = Array.isArray(records) ? records.length : 0;
  if (n < minCohort) {
    return { ok: false, reason: `suppressed: cohort of ${n} is below the minimum cell size of ${minCohort} (small-cell suppression)` };
  }
  const kinds = new Set();
  for (const record of records) {
    for (const value of Object.values(record ?? {})) {
      if (typeof value !== 'string') continue;
      for (const hit of screenText(value)) kinds.add(hit.kind);
    }
  }
  if (kinds.size > 0) {
    return { ok: false, reason: 'refused: direct identifier patterns detected in subject-level inputs; screen and minimize inputs before aggregating', kinds: [...kinds] };
  }
  return { ok: true, cohortSize: n };
}
