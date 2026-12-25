import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { auditLog, type AuditLog } from './audit.js';
import { validateTransportUrl, type SourceName } from './http.js';
export interface EvidenceFixtureProvenance {
  provenance: 'synthetic_test'; source: Exclude<SourceName, 'local-evidence'>;
  sourceUrl: string; sha256: string;
}
// Manifest is a reviewed repository attestation, not a signed authenticity guarantee.
export async function loadEvidenceFixture(name: string, options: { root?: URL; audit?: AuditLog } = {}) {
  const audit = options.audit ?? auditLog;
  try {
    if (!/^[a-z0-9-]+\.(json|xml)$/i.test(name)) throw new TypeError('Invalid evidence fixture filename.');
    const root = options.root ?? new URL('../../test/fixtures/', import.meta.url);
    const manifest = JSON.parse(await readFile(new URL('provenance.json', root), 'utf8'));
    const entry: EvidenceFixtureProvenance | undefined = Object.hasOwn(manifest.fixtures ?? {}, name) ? manifest.fixtures[name] : undefined;
    if (manifest.provenance !== 'synthetic_test' || !Number.isFinite(Date.parse(manifest.createdAt)) || entry?.provenance !== 'synthetic_test' || !['pubmed', 'clinicaltrials'].includes(entry.source)) throw new TypeError('Explicit evidence fixture provenance required.');
    validateTransportUrl(entry.sourceUrl, entry.source);
    const bytes = await readFile(new URL(name, root));
    if (createHash('sha256').update(bytes).digest('hex') !== entry.sha256) throw new TypeError('Evidence fixture provenance hash mismatch.');
    audit.record({ resource_class: 'Fixture', outcome: 'success', host_class: 'offline' });
    return { text: bytes.toString('utf8'), provenance: { ...entry }, createdAt: manifest.createdAt as string };
  } catch (error) {
    audit.record({ resource_class: 'Fixture', outcome: 'denied', host_class: 'offline' });
    throw error;
  }
}
