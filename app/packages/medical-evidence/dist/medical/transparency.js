const prefixes = ['Intended use:', 'Intended user:', 'Inputs used:', 'Missing/unresolved inputs:', 'Basis:'];
export function transparencyHeader(context) {
    const missing = context.missing.filter(line => !prefixes.some(prefix => line.startsWith(prefix)));
    return [
        'Intended use: research/education demo; not medical advice; not a safety clearance.',
        'Intended user: researchers and reviewers evaluating public drug claims and trial methods; not for clinical decisions.',
        `Inputs used: ${context.inputs.length ? context.inputs.join('; ') : 'none available'}.`,
        `Missing/unresolved inputs: ${missing.length ? [...new Set(missing)].join('; ') : 'no additional missing inputs identified; completeness is not established'}.`,
        `Basis: ${context.basis}`
    ];
}
export function transparentLimitations(limitations, context) {
    return [...transparencyHeader(context), ...limitations.filter(l => !prefixes.some(prefix => l.startsWith(prefix)))];
}
export function transparentFinding(finding, context) {
    return { ...finding, limitations: transparentLimitations(finding.limitations, context) };
}
