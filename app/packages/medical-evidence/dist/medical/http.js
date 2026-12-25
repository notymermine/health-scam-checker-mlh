import { readFile } from 'node:fs/promises';
import { request as httpsRequest } from 'node:https';
import { request as httpRequest } from 'node:http';
import { auditLog } from './audit.js';
const origins = { pubmed: 'https://eutils.ncbi.nlm.nih.gov', clinicaltrials: 'https://clinicaltrials.gov' };
export const isLoopback = (url) => ['127.0.0.1', '[::1]'].includes(url.hostname);
export function validateTransportUrl(value, source, policy = {}) {
    if (process.env.NODE_TLS_REJECT_UNAUTHORIZED === '0')
        throw new TypeError('TLS verification must remain enabled.');
    const url = new URL(value);
    const local = policy.localDev;
    if (url.username || url.password || url.hash || !['https:', 'http:'].includes(url.protocol))
        throw new TypeError('Invalid transport endpoint.');
    if (source === 'local-evidence') {
        if (!isLoopback(url) || !local || new URL(local.origin).origin !== local.origin || local.origin !== url.origin)
            throw new TypeError('Local evidence transport requires explicitly configured literal loopback.');
        if (url.protocol === 'http:' && local.allowHttp !== true)
            throw new TypeError('Plain HTTP requires explicit loopback local-dev configuration.');
        if (url.protocol === 'https:' && !local.caBundle)
            throw new TypeError('Loopback HTTPS requires an operator-supplied CA bundle.');
    }
    else if (url.protocol !== 'https:' || url.origin !== origins[source])
        throw new TypeError('Remote source requires its own HTTPS origin.');
    if (policy.credential && (policy.credential.source !== source || policy.credential.origin !== url.origin || /[\r\n]/.test(policy.credential.bearerToken) || !policy.credential.bearerToken))
        throw new TypeError('Credentials are not permitted for this source and origin.');
    return url;
}
async function localResponse(url, caBundle, init) {
    const ca = url.protocol === 'https:' ? await readFile(caBundle) : undefined;
    return new Promise((resolve, reject) => {
        const request = url.protocol === 'https:' ? httpsRequest : httpRequest;
        const req = request(url, { method: 'GET', headers: Object.fromEntries(new Headers(init.headers)), ...(ca ? { ca, rejectUnauthorized: true } : {}), ...(init.signal ? { signal: init.signal } : {}) }, response => {
            const chunks = [];
            let size = 0;
            response.on('data', (chunk) => { size += chunk.length; if (size > 16_000_000)
                req.destroy(new Error('Response size limit exceeded'));
            else
                chunks.push(chunk); });
            response.on('end', () => { try {
                resolve(new Response([204, 205, 304].includes(response.statusCode ?? 0) ? null : Buffer.concat(chunks), { status: response.statusCode ?? 502 }));
            }
            catch {
                reject(new Error('Invalid source response'));
            } });
            response.on('error', reject);
        });
        req.on('error', reject);
        req.end();
    });
}
export function transport(options, source, resource = 'Study') {
    const audit = options.audit ?? auditLog;
    return async (value) => {
        let url;
        try {
            url = validateTransportUrl(value, source, options.transportPolicy);
        }
        catch {
            let host = 'remote';
            try {
                if (isLoopback(new URL(value)))
                    host = 'loopback';
            }
            catch { }
            audit.record({ resource_class: resource, outcome: 'denied', host_class: host });
            throw new TypeError('Transport policy denied endpoint or credentials.');
        }
        const host = isLoopback(url) ? 'loopback' : 'remote';
        const headers = { Accept: 'application/json, application/xml, text/xml;q=0.9' };
        if (options.transportPolicy?.credential)
            headers.Authorization = `Bearer ${options.transportPolicy.credential.bearerToken}`;
        const init = { method: 'GET', redirect: 'error', credentials: 'omit', headers, signal: AbortSignal.timeout(options.timeoutMs ?? 10_000) };
        try {
            const response = options.fetch ? await options.fetch(value, init) : host === 'loopback' ? await localResponse(url, options.transportPolicy?.localDev?.caBundle, init) : await globalThis.fetch(value, init);
            if (!response.ok || response.redirected)
                throw new Error('Source unavailable');
            audit.record({ resource_class: resource, outcome: 'success', host_class: host });
            return response;
        }
        catch {
            audit.record({ resource_class: resource, outcome: 'failure', host_class: host });
            throw new Error('Source request failed; no response content logged.');
        }
    };
}
export const timestamp = (options) => (options.now?.() ?? new Date()).toISOString();
