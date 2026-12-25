import { type AuditLog } from './audit.js';
import { type SourceName } from './http.js';
export interface EvidenceFixtureProvenance {
    provenance: 'synthetic_test';
    source: Exclude<SourceName, 'local-evidence'>;
    sourceUrl: string;
    sha256: string;
}
export declare function loadEvidenceFixture(name: string, options?: {
    root?: URL;
    audit?: AuditLog;
}): Promise<{
    text: string;
    provenance: {
        provenance: "synthetic_test";
        source: Exclude<SourceName, "local-evidence">;
        sourceUrl: string;
        sha256: string;
    };
    createdAt: string;
}>;
