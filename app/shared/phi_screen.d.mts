export interface IdentifierHit { kind: string; label: string; match: string; risk: 'patient' | 'contact' }
export declare const HIGH_RISK_KINDS: string[];
export function screenText(text: string): IdentifierHit[];
export function screenClaims(claims: Array<{ text?: string } | null | undefined>): string[];
export function redactText(text: string): string;
