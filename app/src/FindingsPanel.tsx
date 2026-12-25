import type { ReactNode } from 'react';
import type { CheckFinding, ScanResult } from './contract';
import { SourceBadge, type SourceKind } from './SourceBadge';

const STATUS_LABEL: Record<string, string> = {
  verified: 'record matched',
  concern: 'concern',
  not_verified: 'not verified',
  insufficient_evidence: 'insufficient evidence',
  not_applicable: 'not applicable',
};

function FindingCard({ title, finding, source, children }: { title: string; finding: CheckFinding; source: { kind: SourceKind; label: string }; children?: ReactNode }) {
  const transparency = finding.limitations.filter(l => /^(Intended use|Intended user|Inputs used|Missing or unresolved inputs|Basis):/.test(l));
  const limitations = finding.limitations.filter(l => !transparency.includes(l));
  return (
    <article className={`finding finding-${finding.status}`}>
      <div className="section-head">
        <h3>{title}</h3>
        <SourceBadge kind={source.kind} label={source.label} />
      </div>
      <p className={`status status-${finding.status}`} data-testid={`status-${title}`}>{STATUS_LABEL[finding.status] ?? finding.status}</p>
      <p>{finding.summary}</p>
      {children}
      {transparency.length > 0 && (
        <details open className="transparency">
          <summary>Transparency</summary>
          <ul>{transparency.map((l, i) => <li key={i}>{l}</li>)}</ul>
        </details>
      )}
      {finding.evidence.length > 0 && (
        <details>
          <summary>Evidence ({finding.evidence.length})</summary>
          <ul>
            {finding.evidence.map((e, i) => (
              <li key={i}>
                <strong>{e.sourceId}</strong>
                {e.sourceUrl && <> — <a href={e.sourceUrl} rel="noreferrer">source</a></>}
                {e.excerpt && <blockquote>{e.excerpt}</blockquote>}
                <time>{e.retrievedAt}</time>
              </li>
            ))}
          </ul>
        </details>
      )}
      {limitations.length > 0 && (
        <details>
          <summary>Limitations ({limitations.length})</summary>
          <ul>{limitations.map((l, i) => <li key={i}>{l}</li>)}</ul>
        </details>
      )}
    </article>
  );
}

export function FindingsPanel({ scan }: { scan: ScanResult }) {
  const regulatoryKind: { kind: SourceKind; label: string } =
    scan.meta.regulatoryLookups.startsWith('live') ? { kind: 'live', label: 'live public CMS/FDA queries' }
    : scan.meta.regulatoryLookups.startsWith('offline') ? { kind: 'recorded', label: 'offline fixture responses' }
    : { kind: 'disabled', label: 'live lookups disabled: check abstains' };
  return (
    <div className="findings">
      <div className="section-head">
        <h3>Claim{scan.capturedClaims.length > 1 ? `s (${scan.capturedClaims.length})` : ''}</h3>
        <SourceBadge kind={scan.meta.captureAdapters.startsWith('on-device') || scan.meta.captureAdapters.startsWith('live') ? 'live' : scan.meta.captureAdapters.startsWith('mock') ? 'mock' : 'offline'} label={scan.meta.captureAdapters} />
      </div>
      {scan.capturedClaims.map(c => (
        <blockquote key={c.claimId} className="claim">
          “{c.text}”
          <footer>{c.sourceType} · {c.language}{c.productName ? ` · product: ${c.productName}` : ''}{c.promoterName ? ` · promoter: ${c.promoterName}` : ''}</footer>
        </blockquote>
      ))}
      {(scan.promoterCheck ?? scan.regulatoryCheck) && (
        <FindingCard
          title="Maker / promoter credibility"
          finding={scan.promoterCheck ?? {
            status: 'not_verified',
            summary: 'No maker, producer or influencer identity (name/NPI) was captured in this claim, so their credibility could not be verified. An FDA product record, when shown below, describes product approval status only - it does not by itself establish that a maker, producer or influencer is credible.',
            evidence: [],
            limitations: ['Provide a promoter name or NPI with the claim to run an identity/credentials check against public registries.'],
          }}
          source={regulatoryKind}
        >
          {(() => {
            const comparison = scan.regulatoryCheck?.details?.approvedUseComparison as CheckFinding | undefined;
            return (
              <>
                {scan.regulatoryCheck && (
                  <div className="sub-finding" data-testid="product-approval-record">
                    <p className={`status status-${scan.regulatoryCheck.status}`}>product approval record (product status, not maker credibility): {STATUS_LABEL[scan.regulatoryCheck.status] ?? scan.regulatoryCheck.status}</p>
                    <p>{scan.regulatoryCheck.summary}</p>
                  </div>
                )}
                {comparison && (
                  <div className="sub-finding" data-testid="approved-use-comparison">
                    <p className={`status status-${comparison.status}`}>approved-use comparison: {STATUS_LABEL[comparison.status] ?? comparison.status}</p>
                    <p>{comparison.summary}</p>
                    {scan.meta.drugClaimComparison && <p className="scan-foot">{scan.meta.drugClaimComparison}</p>}
                  </div>
                )}
              </>
            );
          })()}
        </FindingCard>
      )}
      {scan.recallsCheck && <FindingCard title="Complaints & recalls" finding={scan.recallsCheck} source={{ kind: scan.meta.recalls.startsWith('live') ? 'live' : 'offline', label: scan.meta.recalls }} />}
      {scan.clinicalEvidenceCheck && <FindingCard title="Clinical evidence" finding={scan.clinicalEvidenceCheck} source={{ kind: scan.meta.medicalEvidence.startsWith('live') ? 'live' : 'offline', label: scan.meta.medicalEvidence }} />}
      {scan.meta.productGate && (
        <p className="scan-foot identifier-flag" data-testid="product-gate">
          Product gate: {scan.meta.productGate}
        </p>
      )}
      {scan.meta.identifierScreen && (
        <p className={`scan-foot${scan.meta.identifierScreen.startsWith('flagged') ? ' identifier-flag' : ''}`} data-testid="identifier-screen">
          Identifier screen: {scan.meta.identifierScreen}
        </p>
      )}
      <p className="scan-foot">Scan {scan.scanId} · {scan.createdAt}</p>
    </div>
  );
}
