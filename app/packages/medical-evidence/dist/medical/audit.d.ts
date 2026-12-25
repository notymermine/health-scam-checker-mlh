export type ResourceClass = 'Study' | 'Fixture';
export type HostClass = 'remote' | 'loopback' | 'offline';
export interface AuditInput {
    resource_class: ResourceClass;
    outcome: 'success' | 'failure' | 'denied';
    host_class: HostClass;
}
export interface AuditEvent extends AuditInput {
    event_type: 'access';
    timestamp: string;
    session_ref: string;
}
export interface AuditOptions {
    retentionMs?: number;
    rotationMs?: number;
    maxEvents?: number;
    now?: () => number;
}
export declare function createAuditLog(options?: AuditOptions): {
    record(input: AuditInput, ...extra: never[]): void;
    read(): AuditEvent[];
    dispose(): void;
};
export type AuditLog = ReturnType<typeof createAuditLog>;
export declare const auditLog: {
    record(input: AuditInput, ...extra: never[]): void;
    read(): AuditEvent[];
    dispose(): void;
};
