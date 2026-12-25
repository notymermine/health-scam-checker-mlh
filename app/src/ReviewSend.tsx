import { useState } from 'react';
import type { CapturedClaim } from './contract';
import { screenText, redactText } from '../shared/phi_screen.mjs';

// Review-before-transmission step. Nothing leaves the device until the user
// sees the exact text payload, gets warned about possible personal
// identifiers in it, optionally redacts or edits, and explicitly sends.
// Raw screen/media is never part of the payload: only claim text is.
export function ReviewSend({ claims, busy, onSend, onCancel }: {
  claims: CapturedClaim[];
  busy: boolean;
  onSend: (claims: CapturedClaim[]) => void;
  onCancel: () => void;
}) {
  const [texts, setTexts] = useState<Record<string, string>>(
    Object.fromEntries(claims.map(c => [c.claimId, c.text])),
  );
  const [dropped, setDropped] = useState<Set<string>>(new Set());

  const active = claims.filter(c => !dropped.has(c.claimId) && (texts[c.claimId] ?? '').trim().length > 0);
  // Fail closed on apparent patient identifiers: while any active claim still
  // contains an SSN/MRN/DOB pattern, sending is disabled until it is removed
  // or redacted. The server rejects the same patterns regardless of client state.
  const blockers = active.flatMap(c => screenText(texts[c.claimId] ?? '').filter(h => h.risk === 'patient').map(h => h.label));

  return (
    <section aria-label="review before sending" className="review-send">
      <h2>Review before anything leaves this device</h2>
      <p>
        Only the claim text below is sent to this server for checking. This app has no upload path for raw
        screens, photos, or audio, and it does not intentionally store or log what you send (hosting or network
        infrastructure outside the app's own code may keep standard logs). Remove or redact anything personal
        first; this checker is for marketing claims, never for patient information.
      </p>
      {claims.map(c => {
        if (dropped.has(c.claimId)) return null;
        const text = texts[c.claimId] ?? '';
        const hits = screenText(text);
        const patientHits = hits.filter(h => h.risk === 'patient');
        const contactHits = hits.filter(h => h.risk === 'contact');
        return (
          <div key={c.claimId} className="review-claim" data-testid={`review-${c.claimId}`}>
            <textarea
              aria-label={`Claim text ${c.claimId}`}
              value={text}
              rows={3}
              onChange={e => setTexts(t => ({ ...t, [c.claimId]: e.target.value }))}
            />
            {patientHits.length > 0 && (
              <p className="identifier-alert" role="alert">
                Patient information isn't permitted here ({patientHits.map(h => h.label).join(', ')}).
                Remove or redact the flagged text before sending.{' '}
                <button type="button" onClick={() => setTexts(t => ({ ...t, [c.claimId]: redactText(text) }))}>
                  Redact flagged text
                </button>
              </p>
            )}
            {contactHits.length > 0 && (
              <p className="identifier-warning">
                Possible personal info detected: {contactHits.map(h => h.label).join(', ')}.
                Ads often include contact details legitimately; redact if it is not part of the ad.{' '}
                {patientHits.length === 0 && (
                  <button type="button" onClick={() => setTexts(t => ({ ...t, [c.claimId]: redactText(text) }))}>
                    Redact flagged text
                  </button>
                )}
              </p>
            )}
            <button type="button" className="link" onClick={() => setDropped(d => new Set(d).add(c.claimId))}>
              Remove this claim
            </button>
          </div>
        );
      })}
      <div className="review-actions">
        <button
          type="button"
          disabled={busy || active.length === 0 || blockers.length > 0}
          onClick={() => onSend(active.map(c => ({ ...c, text: (texts[c.claimId] ?? '').trim() })))}
        >
          {busy ? 'Checking…' : `Send ${active.length} claim${active.length === 1 ? '' : 's'} for checking`}
        </button>
        <button type="button" className="link" onClick={onCancel}>Cancel</button>
        {blockers.length > 0 && <span className="identifier-alert-text">Sending is blocked until the flagged patient information is removed or redacted.</span>}
      </div>
    </section>
  );
}
