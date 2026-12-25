export type SourceKind = 'mock' | 'live' | 'recorded' | 'synthetic' | 'disabled' | 'offline';

const STYLES: Record<SourceKind, string> = {
  mock: 'badge badge-mock',
  live: 'badge badge-live',
  recorded: 'badge badge-recorded',
  synthetic: 'badge badge-synthetic',
  disabled: 'badge badge-disabled',
  offline: 'badge badge-offline',
};

export function SourceBadge({ kind, label }: { kind: SourceKind; label: string }) {
  return <span className={STYLES[kind]} data-kind={kind}>{label}</span>;
}
