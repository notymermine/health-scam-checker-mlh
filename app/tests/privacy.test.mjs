// @vitest-environment node
// Privacy controls: the shared identifier screen and the aggregation guard.
import { describe, it, expect } from 'vitest';
import { screenText, screenClaims, redactText, HIGH_RISK_KINDS } from '../shared/phi_screen.mjs';
import { guardAggregate, DEFAULT_MIN_COHORT } from '../shared/aggregation_guard.mjs';

describe('identifier screen (best-effort, not de-identification)', () => {
  it('flags common identifier patterns by kind', () => {
    expect(screenText('call 555-123-4567 now').map(h => h.kind)).toEqual(['phone']);
    expect(screenText('ssn 123-45-6789').map(h => h.kind)).toEqual(['ssn']);
    expect(screenText('write to sales@example.com').map(h => h.kind)).toEqual(['email']);
    expect(screenText('MRN: ABC12345').map(h => h.kind)).toEqual(['mrn']);
    expect(screenText('DOB 01/02/1990').map(h => h.kind)).toEqual(['dob']);
  });

  it('classifies patient identifiers as fail-closed risk and contact info as warn-only', () => {
    expect(screenText('MRN: ABC12345')[0].risk).toBe('patient');
    expect(screenText('ssn 123-45-6789')[0].risk).toBe('patient');
    expect(screenText('DOB 01/02/1990')[0].risk).toBe('patient');
    expect(screenText('call 555-123-4567')[0].risk).toBe('contact');
    expect(screenText('sales@example.com')[0].risk).toBe('contact');
    expect(HIGH_RISK_KINDS).toEqual(['ssn', 'mrn', 'dob']);
  });

  it('passes ordinary marketing-claim text clean', () => {
    expect(screenText('DemoCure cures the flu overnight, doctors hate it!')).toEqual([]);
    expect(screenClaims([{ text: 'clinically proven miracle' }])).toEqual([]);
  });

  it('redaction replaces matches with labeled placeholders', () => {
    const out = redactText('call 555-123-4567, MRN: ABC12345');
    expect(out).toContain('[redacted: phone]');
    expect(out).toContain('[redacted: mrn]');
    // placeholders must not re-trigger the screen
    expect(screenText(out)).toEqual([]);
    expect(out).not.toContain('555-123-4567');
    expect(out).not.toContain('ABC12345');
  });
});

describe('aggregation guard', () => {
  const clean = n => Array.from({ length: n }, (_, i) => ({ subject: `synthetic-subject-${i}`, outcome: 'no interaction recorded' }));

  it('suppresses cohorts below the minimum cell size', () => {
    const r = guardAggregate(clean(3), { minCohort: 5 });
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/suppressed: cohort of 3 is below the minimum cell size of 5/);
  });

  it('refuses inputs carrying direct identifier patterns', () => {
    const records = clean(DEFAULT_MIN_COHORT);
    records[2] = { subject: 'call me at 555-123-4567', outcome: 'x' };
    const r = guardAggregate(records);
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/direct identifier patterns detected/);
    expect(r.kinds).toEqual(['phone']);
  });

  it('passes a clean cohort at or above the threshold', () => {
    expect(guardAggregate(clean(DEFAULT_MIN_COHORT))).toEqual({ ok: true, cohortSize: DEFAULT_MIN_COHORT });
    expect(guardAggregate(clean(9), { minCohort: 5 })).toEqual({ ok: true, cohortSize: 9 });
  });
});
