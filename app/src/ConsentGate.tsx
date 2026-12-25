export function ConsentGate({ consented, onConsent }: { consented: boolean; onConsent: (v: boolean) => void }) {
  return (
    <section aria-label="consent" className="consent">
      <h2>Before you capture anything</h2>
      <ul>
        <li>In this demo deployment, image/audio/video is processed by <strong>mock adapters</strong>: sample text is returned and your media is not actually read. If live adapters are ever configured, the badge on the capture panel will say so before you start.</li>
        <li>Only claim text you review and confirm is sent to this server: after extraction you get a review-and-redact step before anything leaves the device. This app has no upload path for raw screens, photos, or audio, and its media-processing routes are disabled in this deployment; any future enabled media path would need its own consent and review terms. The app does not intentionally store or log what you send, though hosting or network infrastructure outside the app's own code may keep standard logs.</li>
        <li>Never enter real patient information; this checker is for marketing claims. Regulatory lookups against public CMS/FDA databases are disabled in this deployment unless explicitly enabled by the operator; disabled checks abstain rather than guess.</li>
      </ul>
      <label className="consent-check">
        <input type="checkbox" checked={consented} onChange={e => onConsent(e.target.checked)} />
        {' '}I understand and consent to capture and checking on these terms.
      </label>
    </section>
  );
}
