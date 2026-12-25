import { type ResourceClass } from './audit.js';
import type { ClientOptions } from './types.js';
export type SourceName = 'pubmed' | 'clinicaltrials' | 'local-evidence';
export interface TransportPolicy {
    localDev?: {
        origin: string;
        allowHttp?: boolean;
        caBundle?: string;
    };
    credential?: {
        source: SourceName;
        origin: string;
        bearerToken: string;
    };
}
export declare const isLoopback: (url: URL) => boolean;
export declare function validateTransportUrl(value: string, source: SourceName, policy?: TransportPolicy): URL;
export declare function transport(options: ClientOptions, source: SourceName, resource?: ResourceClass): (value: string) => Promise<Response>;
export declare const timestamp: (options: ClientOptions) => string;
