import { randomUUID } from 'node:crypto';
export function createAuditLog(options = {}) {
    const retention = options.retentionMs ?? 300_000;
    const rotation = options.rotationMs ?? Math.min(60_000, retention);
    const max = options.maxEvents ?? 256;
    if (![retention, rotation, max].every(n => Number.isSafeInteger(n) && n > 0) || retention > 3_600_000 || rotation > retention || max > 10_000)
        throw new TypeError('Invalid audit retention, rotation or capacity.');
    const now = options.now ?? Date.now;
    let events = [];
    let session = randomUUID();
    let rotatedAt = now();
    let disposed = false;
    const prune = () => { const cutoff = now() - retention; events = events.filter(e => Date.parse(e.timestamp) > cutoff); };
    const timer = setInterval(prune, Math.min(retention, 1000));
    timer.unref();
    return {
        record(input, ...extra) {
            if (!input || typeof input !== 'object' || extra.length || Reflect.ownKeys(input).length !== 3 || Reflect.ownKeys(input).some(key => typeof key !== 'string' || !['resource_class', 'outcome', 'host_class'].includes(key)))
                throw new TypeError('Audit events reject extra or missing fields.');
            if (!['Study', 'Fixture'].includes(input.resource_class) || !['success', 'failure', 'denied'].includes(input.outcome) || !['remote', 'loopback', 'offline'].includes(input.host_class))
                throw new TypeError('Invalid audit event class.');
            if (disposed)
                return;
            prune();
            const time = now();
            if (time - rotatedAt >= rotation || time < rotatedAt) {
                session = randomUUID();
                rotatedAt = time;
            }
            events.push({ event_type: 'access', timestamp: new Date(time).toISOString(), session_ref: session, resource_class: input.resource_class, outcome: input.outcome, host_class: input.host_class });
            if (events.length > max)
                events.splice(0, events.length - max);
        },
        read() { prune(); return events.map(e => ({ ...e })); },
        dispose() { clearInterval(timer); events = []; disposed = true; }
    };
}
export const auditLog = createAuditLog();
