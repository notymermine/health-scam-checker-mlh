import type { CheckFinding } from '../shared/contract.js';
export interface TransparencyContext {
    inputs: string[];
    missing: string[];
    basis: string;
}
export declare function transparencyHeader(context: TransparencyContext): string[];
export declare function transparentLimitations(limitations: string[], context: TransparencyContext): string[];
export declare function transparentFinding(finding: CheckFinding, context: TransparencyContext): CheckFinding;
