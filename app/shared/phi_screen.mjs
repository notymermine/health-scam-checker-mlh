// Best-effort screen for common personal-identifier patterns in claim text.
// Used by the client review step (before anything leaves the device) and by
// the server (transparency flag in scan meta). Single implementation shared
// by both so client and server can never drift apart.
//
// HONEST SCOPE: the pattern set is inspired by identifier categories in the
// HIPAA Safe Harbor de-identification standard (45 CFR 164.514(b)(2)), but a
// pattern screen is NOT de-identification. Absence of a match does not prove
// text is identifier-free, and removing matched patterns does not make data
// de-identified. This control exists to catch obvious accidental inclusions
// (a phone number, an MRN pasted with an ad) so a human can redact them.

// Two risk tiers. CONTACT patterns (phone, email) appear legitimately in
// marketing ads, so they warn and offer redaction but do not block. PATIENT
// patterns (SSN, MRN, date of birth) have no legitimate place in a marketing
// claim: they fail closed - the review step refuses to send and the server
// rejects the request - until the text is removed or redacted.
export const HIGH_RISK_KINDS = ['ssn', 'mrn', 'dob'];

const PATTERNS = [
  { kind: 'ssn', label: 'Social Security number', re: /\b\d{3}-\d{2}-\d{4}\b/ },
  { kind: 'phone', label: 'phone number', re: /(?:\+?1[\s.-]?)?\(\d{3}\)[\s.-]?\d{3}[\s.-]\d{4}\b|(?:\+?1[\s.-])?\b\d{3}[\s.-]\d{3}[\s.-]\d{4}\b/ },
  { kind: 'email', label: 'email address', re: /[\w.+-]+@[\w-]+\.[\w.]+/ },
  { kind: 'mrn', label: 'medical record number', re: /\b(?:mrn|medical record(?:\s*(?:number|no|#))?)\s*[:#]?\s*[a-z0-9-]{4,}/i },
  { kind: 'dob', label: 'date of birth', re: /\b(?:dob|date of birth|born)\s*[:#]?\s*\d{1,2}[/.\-]\d{1,2}[/.\-]\d{2,4}\b/i },
];

// screenText(text) -> [{ kind, label, match }] one entry per matched kind
// (first match only). The match value is returned for the on-device review
// UI; the server uses kinds only and never echoes matched values.
export function screenText(text) {
  if (typeof text !== 'string' || !text) return [];
  const hits = [];
  for (const { kind, label, re } of PATTERNS) {
    const m = text.match(re);
    if (m) hits.push({ kind, label, match: m[0], risk: HIGH_RISK_KINDS.includes(kind) ? 'patient' : 'contact' });
  }
  return hits;
}

// screenClaims(claims) -> deduped list of kinds across claim texts.
export function screenClaims(claims) {
  const kinds = new Set();
  for (const c of claims ?? []) for (const hit of screenText(c?.text)) kinds.add(hit.kind);
  return [...kinds];
}

// redactText(text) -> text with matched patterns replaced by [redacted: <kind>].
// Placeholders use the short kind on purpose: they must not re-trigger the
// patterns themselves (a placeholder containing "medical record number"
// would). A convenience for the review UI; the user can further edit.
export function redactText(text) {
  if (typeof text !== 'string') return text;
  let out = text;
  for (const { kind, re } of PATTERNS) {
    const g = new RegExp(re.source, re.flags.includes('i') ? 'gi' : 'g');
    out = out.replace(g, `[redacted: ${kind}]`);
  }
  return out;
}
