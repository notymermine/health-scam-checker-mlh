export const dimensions = ['population', 'intervention', 'comparator', 'outcome', 'formulation', 'dose'];
export function hasEvidence(ref) {
    return Boolean(ref.sourceId.trim() && ref.sourceUrl && /^https:\/\//.test(ref.sourceUrl) &&
        ref.excerpt?.trim() && Number.isFinite(Date.parse(ref.retrievedAt)));
}
export function sourceContains(study, ref) {
    return hasEvidence(ref) && ref.sourceId === study.reference.sourceId &&
        ref.sourceUrl === study.reference.sourceUrl &&
        [study.title, study.abstract, study.fullText].some(text => text?.includes(ref.excerpt));
}
export function deduplicateStudies(studies) {
    const ids = new Set();
    const dois = new Set();
    return studies.filter(study => {
        const doi = study.doi?.toLowerCase().replace(/^https?:\/\/(dx\.)?doi.org\//, '').trim();
        const duplicate = ids.has(study.id) || Boolean(doi && dois.has(doi));
        ids.add(study.id);
        if (doi)
            dois.add(doi);
        return !duplicate;
    });
}
