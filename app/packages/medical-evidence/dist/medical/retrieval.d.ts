import type { ClientOptions, RetrievalResult, StudyDesign } from './types.js';
export declare function classifyPublicationTypes(types: string[]): StudyDesign;
export declare function retrievePubMed(query: string, options?: ClientOptions & {
    limit?: number;
    sort?: string;
}): Promise<RetrievalResult>;
export declare function retrieveClinicalTrials(query: string, options?: ClientOptions & {
    pageToken?: string;
    limit?: number;
}): Promise<RetrievalResult>;
/** Claim-facing entry point: raw advertising text must pass query integrity first.
 * retrievePubMed remains the low-level API for already constructed search queries.
 */
export declare function retrieveClaimPubMed(claimText: string, options?: ClientOptions & {
    limit?: number;
    productName?: string;
}): Promise<RetrievalResult & {
    query?: string;
}>;
