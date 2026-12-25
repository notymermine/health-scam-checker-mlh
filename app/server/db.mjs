// Company scan database - SYNTHETIC PROTOTYPE ONLY.
// Not wired into /api/verify and collects no real user data until the owner
// approves the exact field/retention/access/consent scope.
//
// Design: normalized, privacy-safe core separated from sensitive scan text.
// - products / sources / check_results are reusable company-wide records.
//   CAUTION: check summaries can quote claim text and scans.promoter_name is
//   user-derived, so "core" is not automatically non-sensitive; treat every
//   table as restricted-access. Whether claim text, promoter names or only
//   check+source references may be stored is an owner decision pending.
// - scan_claims holds user-reviewed claim text in its OWN table so retention
//   deletion can erase it without touching the reusable core. Redaction is
//   best-effort, so this text is treated as sensitive.
// - scan_id is a random UUID (never a hash of the claim text).
// - Access control (who in the company may read/delete) is a deployment
//   decision not made here; this module exposes no network surface and stays
//   unwired from /api/verify until the owner approves field/retention/access/
//   consent scope. Ship disabled-by-default behind explicit configuration.
// Storage: node:sqlite (built-in, no external service). File path is the
// caller's choice; tests use :memory:.
import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';

export const SCHEMA = `
CREATE TABLE IF NOT EXISTS products (
  product_id TEXT PRIMARY KEY,
  product_name TEXT NOT NULL UNIQUE,
  first_seen_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sources (
  source_id TEXT PRIMARY KEY,
  source_url TEXT NOT NULL UNIQUE,
  source_kind TEXT NOT NULL,
  first_retrieved_at TEXT NOT NULL,
  last_retrieved_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS check_results (
  check_id TEXT PRIMARY KEY,
  check_type TEXT NOT NULL CHECK (check_type IN ('promoter_credibility','regulatory_record','recalls_complaints','clinical_methodology')),
  status TEXT NOT NULL,
  summary TEXT NOT NULL,
  limitations_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS check_result_sources (
  check_id TEXT NOT NULL REFERENCES check_results(check_id),
  source_id TEXT NOT NULL REFERENCES sources(source_id),
  PRIMARY KEY (check_id, source_id)
);
CREATE TABLE IF NOT EXISTS scans (
  scan_id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  product_id TEXT REFERENCES products(product_id),
  promoter_name TEXT,
  expires_at TEXT
);
-- Sensitive user-reviewed text lives ONLY here, keyed by scan_id, so a
-- retention purge erases it without touching the reusable records above.
CREATE TABLE IF NOT EXISTS scan_claims (
  scan_id TEXT PRIMARY KEY REFERENCES scans(scan_id) ON DELETE CASCADE,
  claim_text TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS scan_checks (
  scan_id TEXT NOT NULL REFERENCES scans(scan_id),
  check_id TEXT NOT NULL REFERENCES check_results(check_id),
  PRIMARY KEY (scan_id, check_id)
);
`;

export function openDatabase(path = ':memory:') {
  const db = new DatabaseSync(path);
  db.exec('PRAGMA foreign_keys = ON');
  db.exec(SCHEMA);
  return db;
}

const now = () => new Date().toISOString();

export function upsertProduct(db, productName) {
  const name = (productName ?? '').trim().toLowerCase();
  if (!name) return null;
  const existing = db.prepare('SELECT product_id FROM products WHERE product_name = ?').get(name);
  if (existing) {
    db.prepare('UPDATE products SET last_seen_at = ? WHERE product_id = ?').run(now(), existing.product_id);
    return existing.product_id;
  }
  const id = randomUUID();
  db.prepare('INSERT INTO products (product_id, product_name, first_seen_at, last_seen_at) VALUES (?,?,?,?)').run(id, name, now(), now());
  return id;
}

export function upsertSource(db, { url, kind }) {
  const existing = db.prepare('SELECT source_id FROM sources WHERE source_url = ?').get(url);
  if (existing) {
    db.prepare('UPDATE sources SET last_retrieved_at = ? WHERE source_id = ?').run(now(), existing.source_id);
    return existing.source_id;
  }
  const id = randomUUID();
  db.prepare('INSERT INTO sources (source_id, source_url, source_kind, first_retrieved_at, last_retrieved_at) VALUES (?,?,?,?,?)').run(id, url, kind, now(), now());
  return id;
}

// finding: { status, summary, limitations[], evidence: [{ sourceUrl, sourceId }] }
export function recordCheck(db, checkType, finding) {
  const checkId = randomUUID();
  db.prepare('INSERT INTO check_results (check_id, check_type, status, summary, limitations_json, created_at) VALUES (?,?,?,?,?,?)')
    .run(checkId, checkType, finding.status, finding.summary, JSON.stringify(finding.limitations ?? []), now());
  for (const ev of finding.evidence ?? []) {
    if (!ev.sourceUrl) continue;
    const sourceId = upsertSource(db, { url: ev.sourceUrl, kind: ev.sourceId ?? 'unknown' });
    db.prepare('INSERT OR IGNORE INTO check_result_sources (check_id, source_id) VALUES (?,?)').run(checkId, sourceId);
  }
  return checkId;
}

// retentionDays: null = no expiry recorded until the owner sets policy.
export function recordScan(db, { claimText, productName, promoterName, checks = [], retentionDays = null }) {
  const scanId = randomUUID();
  const productId = upsertProduct(db, productName);
  const expiresAt = retentionDays == null ? null : new Date(Date.now() + retentionDays * 86400_000).toISOString();
  db.prepare('INSERT INTO scans (scan_id, created_at, product_id, promoter_name, expires_at) VALUES (?,?,?,?,?)')
    .run(scanId, now(), productId, promoterName ?? null, expiresAt);
  db.prepare('INSERT INTO scan_claims (scan_id, claim_text, created_at) VALUES (?,?,?)').run(scanId, claimText, now());
  for (const { type, finding } of checks) {
    const checkId = recordCheck(db, type, finding);
    db.prepare('INSERT INTO scan_checks (scan_id, check_id) VALUES (?,?)').run(scanId, checkId);
  }
  return scanId;
}

// Retention purge: removes expired scans and their claim text; reusable
// product/source/check records stay.
export function purgeExpired(db) {
  const rows = db.prepare('SELECT scan_id FROM scans WHERE expires_at IS NOT NULL AND expires_at <= ?').all(now());
  for (const { scan_id } of rows) deleteScan(db, scan_id);
  return rows.length;
}

export function deleteScan(db, scanId) {
  db.prepare('DELETE FROM scan_claims WHERE scan_id = ?').run(scanId);
  db.prepare('DELETE FROM scan_checks WHERE scan_id = ?').run(scanId);
  db.prepare('DELETE FROM scans WHERE scan_id = ?').run(scanId);
}
