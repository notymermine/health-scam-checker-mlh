import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, cp, readFile, writeFile, rm, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { createServer as createHttpServer } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import { execFileSync } from 'node:child_process';
import * as medical from '../dist/medical/index.js';
import { transport, createAuditLog, loadEvidenceFixture, assessClinicalEvidence, evaluateGarg } from '../dist/medical/index.js';

globalThis.fetch = async () => { throw new Error('No remote network in enforcement tests'); };
const checkHeader = lines => {
  const prefixes = ['Intended use:', 'Intended user:', 'Inputs used:', 'Missing/unresolved inputs:', 'Basis:'];
  prefixes.forEach((prefix, i) => assert.ok(lines[i]?.startsWith(prefix), `${prefix} must appear at header position ${i}`));
  assert.match(lines[0], /research\/education demo; not medical advice; not a safety clearance/);
};
async function temporary(t, prefix) {
  const dir = await mkdtemp(join(tmpdir(), prefix)); t.after(() => rm(dir, { recursive: true, force: true })); return dir;
}
async function listen(t, server) {
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  return server.address().port;
}

test('transport denies plain-HTTP remote URLs, arbitrary origins, URL credentials and cross-source redirects before fetch', async () => {
  let calls = 0;
  const get = transport({ fetch: async () => { calls++; return Response.json({}); } }, 'clinicaltrials', 'Study');
  for (const url of ['http://clinicaltrials.gov/api/v2/studies', 'https://example.invalid/', 'https://user:secret@clinicaltrials.gov/api/v2/studies']) await assert.rejects(get(url), /policy denied/);
  assert.equal(calls, 0);
  await assert.rejects(transport({ fetch: async (_, init) => { assert.equal(init.redirect, 'error'); return new Response('', { status: 302 }); } }, 'clinicaltrials')('https://clinicaltrials.gov/api/v2/studies'), /Source request failed/);
});

test('transport accepts plain HTTP only for explicitly configured evidence-test loopback', async t => {
  const server = createHttpServer((_, res) => { res.setHeader('content-type', 'application/json'); res.end('{"synthetic":true}'); });
  const port = await listen(t, server); const origin = `http://127.0.0.1:${port}`;
  await assert.rejects(transport({}, 'local-evidence')(`${origin}/fixture`), /policy denied/);
  await assert.rejects(transport({ transportPolicy: { localDev: { origin } } }, 'local-evidence')(`${origin}/fixture`), /policy denied/);
  const response = await transport({ transportPolicy: { localDev: { origin, allowHttp: true } } }, 'local-evidence')(`${origin}/fixture`);
  assert.deepEqual(await response.json(), { synthetic: true });
  let calls = 0;
  await assert.rejects(transport({ transportPolicy: { localDev: { origin: 'http://remote.example', allowHttp: true } }, fetch: async () => { calls++; return Response.json({}); } }, 'local-evidence')('http://remote.example/'), /policy denied/);
  assert.equal(calls, 0);
});

test('configured IPv6 loopback transport preserves GET, redirect refusal and credential omission', async () => {
  const origin = 'http://[::1]:9300';
  const response = await transport({ transportPolicy: { localDev: { origin, allowHttp: true } }, fetch: async (_, init) => {
    assert.equal(init.method, 'GET'); assert.equal(init.redirect, 'error'); assert.equal(init.credentials, 'omit'); return Response.json({});
  } }, 'local-evidence')(`${origin}/fixture`);
  assert.equal(response.status, 200);
});

test('native loopback HTTPS verifies the operator CA and rejects untrusted certificates', async t => {
  const dir = await temporary(t, 'loopback-ca-');
  const key = join(dir, 'key.pem'); const cert = join(dir, 'ca.pem');
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert, '-days', '1', '-subj', '/CN=synthetic-loopback', '-addext', 'subjectAltName=IP:127.0.0.1'], { stdio: 'ignore' });
  const server = createHttpsServer({ key: await readFile(key), cert: await readFile(cert) }, (_, res) => res.end('synthetic-loopback'));
  const port = await listen(t, server); const origin = `https://127.0.0.1:${port}`;
  await assert.rejects(transport({ transportPolicy: { localDev: { origin } } }, 'local-evidence')(origin), /policy denied/);
  assert.equal(await (await transport({ transportPolicy: { localDev: { origin, caBundle: cert } } }, 'local-evidence')(origin)).text(), 'synthetic-loopback');
  const other = join(dir, 'other.pem');
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', join(dir, 'other-key.pem'), '-out', other, '-days', '1', '-subj', '/CN=untrusted'], { stdio: 'ignore' });
  await assert.rejects(transport({ transportPolicy: { localDev: { origin, caBundle: other } } }, 'local-evidence')(origin), /Source request failed/);
});

test('credentials are confined to their exact source and origin; ambient tokens are unused', async () => {
  const credential = { source: 'pubmed', origin: 'https://eutils.ncbi.nlm.nih.gov', bearerToken: 'test-source-only-token' };
  let calls = 0;
  const fetch = async (_, init) => { calls++; assert.equal(new Headers(init.headers).get('Authorization'), 'Bearer test-source-only-token'); return Response.json({}); };
  await transport({ transportPolicy: { credential }, fetch }, 'pubmed')('https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi');
  await assert.rejects(transport({ transportPolicy: { credential }, fetch }, 'clinicaltrials')('https://clinicaltrials.gov/api/v2/studies'), /policy denied/);
  await assert.rejects(transport({ transportPolicy: { credential: { ...credential, origin: 'https://different.invalid' } }, fetch }, 'pubmed')('https://eutils.ncbi.nlm.nih.gov/'), /policy denied/);
  assert.equal(calls, 1);
  await transport({ fetch: async (_, init) => { assert.equal(new Headers(init.headers).has('Authorization'), false); return Response.json({}); } }, 'clinicaltrials')('https://clinicaltrials.gov/api/v2/studies');
});

for (const mutation of ['missing marker', 'missing entry marker', 'changed fixture bytes', 'wrong source', 'plain HTTP source', 'invalid timestamp']) {
  test(`evidence fixture provenance rejects ${mutation}`, async t => {
    const dir = await temporary(t, 'evidence-provenance-');
    await cp(new URL('./fixtures/', import.meta.url), dir, { recursive: true });
    const root = pathToFileURL(`${dir}/`); const metadataFile = new URL('provenance.json', root);
    const metadata = JSON.parse(await readFile(metadataFile));
    if (mutation === 'missing marker') delete metadata.provenance;
    else if (mutation === 'missing entry marker') delete metadata.fixtures['search.json'].provenance;
    else if (mutation === 'changed fixture bytes') await writeFile(new URL('search.json', root), '{}');
    else if (mutation === 'wrong source') metadata.fixtures['search.json'].source = 'unconfigured';
    else if (mutation === 'plain HTTP source') metadata.fixtures['search.json'].sourceUrl = 'http://eutils.ncbi.nlm.nih.gov/';
    else metadata.createdAt = 'not-recorded';
    await writeFile(metadataFile, JSON.stringify(metadata));
    await assert.rejects(loadEvidenceFixture('search.json', { root }));
  });
}

test('all disk evidence fixtures are hash-bound and explicitly identified as synthetic tests', async () => {
  for (const name of ['search.json', 'summary.json', 'pubmed.xml', 'trials.json']) {
    const result = await loadEvidenceFixture(name);
    assert.equal(result.provenance.provenance, 'synthetic_test');
    assert.ok(result.text.length > 0);
  }
  await assert.rejects(loadEvidenceFixture('../package.json'), /filename/);
  await assert.rejects(loadEvidenceFixture('unregistered.json'), /provenance/);
});

test('audit events have exactly six metadata fields and omit success/failure payload context', async () => {
  const audit = createAuditLog();
  try {
    await transport({ audit, fetch: async () => Response.json({ name: 'secret-name', token: 'secret-token' }) }, 'clinicaltrials')('https://clinicaltrials.gov/api/v2/studies?query.term=secret-query');
    await assert.rejects(transport({ audit, fetch: async () => { throw new Error('secret-payload secret-token'); } }, 'pubmed')('https://eutils.ncbi.nlm.nih.gov/?term=secret-query'), /Source request failed/);
    await loadEvidenceFixture('search.json', { audit });
    const events = audit.read(); assert.equal(events.length, 3);
    for (const event of events) {
      assert.deepEqual(Object.keys(event).sort(), ['event_type', 'timestamp', 'session_ref', 'resource_class', 'outcome', 'host_class'].sort());
      assert.match(event.timestamp, /^\d{4}-\d{2}-\d{2}T.*Z$/);
      assert.match(event.session_ref, /^[a-f0-9-]{36}$/);
    }
    assert.doesNotMatch(JSON.stringify(events), /secret-|https?:|Bearer|esearch|FixtureIngredient/);
    assert.throws(() => audit.record({ resource_class: 'secret-payload', outcome: 'success', host_class: 'remote' }), /Invalid audit event/);
  } finally { audit.dispose(); }
});

test('audit rejects every extra event field rather than silently dropping payloads', () => {
  const audit = createAuditLog();
  try {
    for (const key of ['payload', 'url', 'name', 'DOB', 'MRN', 'token', 'fixture', 'timestamp', 'session_ref', 'event_type']) {
      assert.throws(() => audit.record({ resource_class: 'Study', outcome: 'success', host_class: 'remote', [key]: 'forbidden-value' }), /extra or missing/);
    }
    assert.throws(() => audit.record({ resource_class: 'Study', outcome: 'success', host_class: 'remote' }, 'extra-payload'), /extra or missing/);
    const symbolic = { resource_class: 'Study', outcome: 'success', host_class: 'remote', [Symbol('payload')]: 'hidden' };
    assert.throws(() => audit.record(symbolic), /extra or missing/);
    const hidden = { resource_class: 'Study', outcome: 'success', host_class: 'remote' };
    Object.defineProperty(hidden, 'payload', { value: 'hidden' });
    assert.throws(() => audit.record(hidden), /extra or missing/);
    assert.deepEqual(audit.read(), []);
  } finally { audit.dispose(); }
});

test('audit retention, capacity, rotating references and disposal are enforced', () => {
  let time = Date.parse('2026-11-08T00:00:00Z');
  const audit = createAuditLog({ retentionMs: 100, rotationMs: 25, maxEvents: 2, now: () => time });
  const event = { resource_class: 'Study', outcome: 'success', host_class: 'offline' };
  audit.record(event); const first = audit.read()[0].session_ref;
  time += 30; audit.record(event); assert.notEqual(audit.read()[1].session_ref, first);
  audit.record(event); assert.equal(audit.read().length, 2);
  time += 101; assert.deepEqual(audit.read(), []);
  audit.dispose(); audit.record(event); assert.deepEqual(audit.read(), []);
  assert.throws(() => createAuditLog({ retentionMs: 3_600_001 }), /Invalid audit/);
});

test('clinical findings and both appraisal branches carry leading transparency without changing CheckFinding keys', () => {
  const empty = assessClinicalEvidence({}, [], {}).finding;
  checkHeader(empty.limitations);
  assert.deepEqual(Object.keys(empty).sort(), ['status', 'summary', 'evidence', 'limitations'].sort());
  assert.equal(empty.status, 'insufficient_evidence');
  const claim = { population: 'adults', intervention: 'test ingredient', comparator: 'placebo', outcome: 'sleep quality', formulation: 'capsule', dose: '10 mg oral daily for 4 weeks' };
  const sentence = 'Sleep quality showed no significant improvement.';
  const text = `${Object.values(claim).join('; ')}. ${sentence}`;
  const ref = { sourceId: 'synthetic-paper', sourceUrl: 'https://example.invalid/', excerpt: text, retrievedAt: '2026-11-07T00:00:00Z' };
  const study = { id: ref.sourceId, title: 'Test', abstract: text, design: 'rct', reference: ref, limitations: [] };
  const extraction = { dimensions: Object.fromEntries(Object.entries(claim).map(([key, value]) => [key, { value, evidence: { ...ref, excerpt: value } }])), result: { direction: 'benefit', evidence: { ...ref, excerpt: sentence } } };
  const finding = assessClinicalEvidence(claim, [study], { [study.id]: extraction }).finding;
  assert.equal(finding.status, 'concern'); checkHeader(finding.limitations);
  assert.deepEqual(Object.keys(finding).sort(), Object.keys(empty).sort());
  checkHeader(evaluateGarg({ ...study, design: 'registry' }).limitations);
  const quality = evaluateGarg(study); checkHeader(quality.limitations);
  assert.equal(quality.studyQuality.totalScore, null);
  assert.match(quality.limitations[3], /treatment_allocation/);
});

test('public medical exports and build output omit removed feature machinery', async () => {
  const built = await readdir(new URL('../dist/medical/', import.meta.url));
  for (const removedFile of ['fhir.js', 'demoProfiles.js', 'safety.js', 'interactions.js', 'labelRecordings.js']) assert.equal(built.includes(removedFile), false, removedFile);
  for (const removed of ['readFhirPatient', 'runDemoSafety', 'mapSyntheticFhir', 'demoProfiles', 'smartDemoProfiles', 'checkPatientSafety', 'checkMedicationInteractions', 'retrieveDrugLabels']) assert.equal(removed in medical, false, removed);
});

test('transport rejects global TLS-verification bypass before any request', async () => {
  const original = process.env.NODE_TLS_REJECT_UNAUTHORIZED;
  let calls = 0;
  try {
    process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
    await assert.rejects(transport({ fetch: async () => { calls++; return Response.json({}); } }, 'clinicaltrials')('https://clinicaltrials.gov/api/v2/studies'), /policy denied/);
    assert.equal(calls, 0);
  } finally {
    if (original === undefined) delete process.env.NODE_TLS_REJECT_UNAUTHORIZED;
    else process.env.NODE_TLS_REJECT_UNAUTHORIZED = original;
  }
});
