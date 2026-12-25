// Appraisal chain for /api/verify. Chains: CapturedClaim[] -> medical evidence
// appraisal (Agent 01, recorded-replay offline default) -> regulatory/identity
// checks (Agent 03, Python child process, live lookups only with LIVE_LOOKUPS=1)
// -> ScanResult on the frozen shared contract.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { assessClinicalEvidence } from '../packages/medical-evidence/dist/medical/matching.js';
import { retrieveClaimPubMed } from '../packages/medical-evidence/dist/medical/retrieval.js';
import { isCapturedClaim } from './contract-validate.mjs';
import { screenClaims, HIGH_RISK_KINDS } from '../shared/phi_screen.mjs';
import { checkDrugClaim } from './drug_claim.mjs';
import { checkRecalls } from './recalls.mjs';
import { identifyHealthProduct, GATE_LABEL, GATE_SUMMARY } from './product_gate.mjs';

const RUNNER = fileURLToPath(new URL('./regulatory_runner.py', import.meta.url));

export function regulatoryMode(env) {
  return env.LIVE_LOOKUPS === '1' ? 'live' : (env.REGULATORY_FIXTURES === '1' ? 'fixture' : 'disabled');
}

export function runRegulatory(request, mode) {
  // Serverless deployments (no python3 in a Node function) route the same
  // request to the token-gated Python function hosting the identical runner.
  // Unset locally: behavior unchanged (spawn python3 as before).
  const endpoint = process.env.VERIHEALTH_REGULATORY_URL;
  if (endpoint) return runRegulatoryHttp(request, mode, endpoint);
  return new Promise((resolve, reject) => {
    const child = spawn('python3', [RUNNER], { stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill(); reject(new Error('regulatory runner timed out')); }, 15_000);
    child.stdout.on('data', d => { out += d; });
    child.stderr.on('data', d => { err += d; });
    child.on('error', e => { clearTimeout(timer); reject(e); });
    child.on('close', code => {
      clearTimeout(timer);
      if (code !== 0) return reject(new Error('regulatory runner failed: ' + err.slice(0, 300)));
      try { resolve(JSON.parse(out)); } catch (e) { reject(new Error('regulatory runner returned invalid JSON')); }
    });
    child.stdin.end(JSON.stringify({ ...request, mode }));
  });
}

// Clinical evidence appraisal. Offline default: no live study retrieval, an
// empty study set always yields an honest insufficient-evidence finding.
// LIVE_LOOKUPS=1 runs a real PubMed query through the medical module's
// transport policy (HTTPS-only). Retrieved studies carry NO curated
// extractions, so matches are provisional and the finding still abstains
// unless evidence genuinely supports more; retrieval failure abstains.
async function runRegulatoryHttp(request, mode, endpoint) {
  const token = process.env.VERIHEALTH_INTERNAL_TOKEN ?? '';
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-internal-token': token },
    body: JSON.stringify({ ...request, mode }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error('regulatory endpoint failed: HTTP ' + response.status);
  return response.json();
}

export async function clinicalEvidence(claimText, productName, options = {}) {
  const claim = {};
  if (productName) claim.intervention = productName;
  if (!options.live) {
    const { finding } = assessClinicalEvidence(claim, [], {},
      ['Live study retrieval is disabled in this demo deployment; no PubMed or ClinicalTrials.gov search was performed for: ' + claimText.slice(0, 120)]);
    return { finding, label: 'offline: no live study retrieval in this deployment' };
  }
  let retrieval;
  try {
    retrieval = await retrieveClaimPubMed(claimText, { limit: 5, productName, ...(options.fetch ? { fetch: options.fetch } : {}) });
  } catch (error) {
    retrieval = { studies: [], limitations: ['PubMed retrieval failed (' + String(error?.message ?? error).slice(0, 120) + '); this does not establish that no studies exist.'] };
  }
  if (!retrieval.query && retrieval.limitations.includes('no biomedical entity identified; literature retrieval not applicable')) {
    const { finding } = assessClinicalEvidence(claim, [], {}, retrieval.limitations);
    return { finding, label: 'no biomedical entity identified; literature retrieval not applicable' };
  }
  const limitations = ['Live PubMed search performed, but no curated study extractions exist in this deployment; any match is provisional and requires critical appraisal.', ...retrieval.limitations];
  const { finding } = assessClinicalEvidence(claim, retrieval.studies, {}, limitations);
  return { finding, label: `live PubMed query (${retrieval.studies.length} record(s), no curated extraction; provisional)` };
}

export async function verifyScan(body, env = process.env) {
  if (!body || !Array.isArray(body.claims) || body.claims.length === 0 || body.claims.length > 20) {
    throw Object.assign(new Error('claims must be a non-empty array of at most 20 CapturedClaim objects'), { statusCode: 400 });
  }
  for (const claim of body.claims) {
    if (!isCapturedClaim(claim)) throw Object.assign(new Error('claim fails the shared CapturedClaim contract'), { statusCode: 400 });
  }
  // Fail closed on apparent patient identifiers. Contact info (phone/email)
  // is legitimate in marketing ads and only flags in meta, but SSN/MRN/DOB
  // patterns have no place in a claim: refuse server-side regardless of what
  // any client did, until an authorized safe flow for patient data exists.
  const highRisk = screenClaims(body.claims).filter(k => HIGH_RISK_KINDS.includes(k));
  if (highRisk.length > 0) {
    throw Object.assign(new Error(`patient information isn't permitted here (flagged pattern kind(s): ${highRisk.join(', ')}) - remove or redact the flagged text and resubmit. The screen is best-effort and pattern-based, not a guarantee of detection.`), { statusCode: 400 });
  }
  const primary = body.claims[0];
  const productName = primary.productName ?? primary.text.slice(0, 80);

  // Source labeling must describe the actual path each claim took. Pasted
  // text never touches an OCR/STT adapter; only media claims do. Computed
  // before the gate so a gate stop still reports real capture provenance.
  const mediaClaims = body.claims.filter(c => c.sourceType !== 'text');
  const captureAdapters = mediaClaims.length === 0
    ? 'direct text input; no OCR/STT adapter involved'
    : (body.captureAdapters === 'live'
        ? 'on-device OCR + speech-to-text for media claims'
        : body.captureAdapters === 'ocr-live'
          ? 'on-device OCR for image claims'
          : body.captureAdapters === 'stt-live'
            ? 'on-device speech-to-text for audio claims'
            : body.captureAdapters === 'ocr-live-stt-mock'
              ? 'on-device OCR for image claims; sample text (audio transcription unavailable) for audio claims'
              : body.captureAdapters === 'stt-live-ocr-mock'
                ? 'on-device speech-to-text for audio claims; sample text (OCR unavailable) for image claims'
                : `mock OCR/STT adapters (sample text, media not read) for ${mediaClaims.length} media claim(s)`);

  // Front gate: a scan that does not plausibly concern a health product or
  // health claim stops here and asks for a clearer label. No credibility,
  // recall, or clinical check runs, and no external lookup fires. The gate
  // never issues a verdict about a product.
  const gate = identifyHealthProduct(body.claims.map(c => c.text).join('\n'), primary.productName);
  if (!gate.identified) {
    const gateKinds = screenClaims(body.claims);
    return {
      scanId: 'scan_' + createHash('sha256').update(JSON.stringify(body.claims) + Date.now()).digest('hex').slice(0, 16),
      capturedClaims: body.claims,
      clinicalEvidenceCheck: { status: 'insufficient_evidence', summary: GATE_SUMMARY, evidence: [], limitations: ['Identification is a best-effort vocabulary/signal screen; a genuine health product with an unclear label may need a rescan.'] },
      createdAt: new Date().toISOString(),
      meta: {
        captureAdapters,
        medicalEvidence: GATE_LABEL,
        recalls: 'not run (no health product identified)',
        regulatoryLookups: 'not run (no health product identified)',
        productGate: GATE_LABEL,
        identifierScreen: gateKinds.length > 0
          ? `flagged: possible ${gateKinds.join(', ')} pattern(s) in submitted claim text (best-effort screen; not de-identified)`
          : 'no common identifier patterns detected (best-effort screen)',
      },
    };
  }

  const mode = regulatoryMode(env);

  const [clinical, regulatoryCheck, promoterCheck, drugClaim, recalls] = await Promise.all([
    clinicalEvidence(primary.text, primary.productName, { live: mode === 'live' }),
    primary.productName
      ? runRegulatory({ action: 'check_product', query: { productName: primary.productName } }, mode)
      : Promise.resolve(undefined),
    body.promoter && (body.promoter.npi || (body.promoter.firstName && body.promoter.lastName))
      ? runRegulatory({ action: 'promoter', fields: { npi: body.promoter.npi ?? '', first_name: body.promoter.firstName ?? '', last_name: body.promoter.lastName ?? '', state: body.promoter.state ?? '' } }, mode)
      : Promise.resolve(undefined),
    primary.productName
      ? checkDrugClaim(primary.text, primary.productName, { live: mode === 'live' })
      : Promise.resolve(undefined),
    primary.productName
      ? checkRecalls(primary.productName, { live: mode === 'live' })
      : Promise.resolve(undefined),
  ]);

  // The approved-label comparison is supporting detail of the regulatory
  // record, not a separate check: fold it in so the panel count matches the
  // scope (promoter credibility, regulatory record + recalls, clinical
  // methodology).
  if (regulatoryCheck && drugClaim) {
    regulatoryCheck.details = { ...(regulatoryCheck.details ?? {}), approvedUseComparison: drugClaim.finding };
  }

  return {
    scanId: 'scan_' + createHash('sha256').update(JSON.stringify(body.claims) + Date.now()).digest('hex').slice(0, 16),
    capturedClaims: body.claims,
    ...(promoterCheck ? { promoterCheck } : {}),
    ...(regulatoryCheck ? { regulatoryCheck } : {}),
    clinicalEvidenceCheck: clinical.finding,
    ...(recalls ? { recallsCheck: recalls.finding } : {}),
    createdAt: new Date().toISOString(),
    meta: {
      captureAdapters,
      medicalEvidence: clinical.label,
      recalls: recalls?.label ?? 'not run (no product name)',
      regulatoryLookups: mode === 'live' ? 'live CMS NPPES / openFDA queries' : (mode === 'fixture' ? 'offline fixture responses' : 'disabled in this deployment; checks abstain'),
      // Transparency flag from the best-effort identifier screen (kinds only,
      // never matched values; the screen is not de-identification - see
      // shared/phi_screen.mjs). Ads legitimately contain phone numbers etc.,
      // so flagged claims are still checked; the client review step is where
      // redaction happens before anything is sent.
      drugClaimComparison: drugClaim?.label ?? 'not run (no product name)',
      identifierScreen: (() => {
        const kinds = screenClaims(body.claims);
        return kinds.length > 0
          ? `flagged: possible ${kinds.join(', ')} pattern(s) in submitted claim text (best-effort screen; not de-identified)`
          : 'no common identifier patterns detected (best-effort screen)';
      })(),
    },
  };
}
