import { literatureQuery, NO_BIOMEDICAL_ENTITY, BACKGROUND_LITERATURE } from './claim-query.js';
import type { ClientOptions, RetrievalResult, Study, StudyDesign } from './types.js';
import { deduplicateStudies } from './types.js';
import { timestamp, transport } from './http.js';
import { nodes, parseXml, value } from './xml.js';

const eutils = 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/';
const endpoint = (path: string, params: Record<string, string>) => `${eutils}${path}?${new URLSearchParams({ db: 'pubmed', ...params })}`;
export function classifyPublicationTypes(types: string[]): StudyDesign {
  const has = (s: string) => types.some(t => t.toLowerCase() === s);
  if (has('case reports')) return 'case_report';
  if (has('meta-analysis')) return 'meta_analysis';
  if (has('systematic review')) return 'systematic_review';
  if (has('randomized controlled trial')) return 'rct';
  if (has('observational study')) return 'observational';
  if (has('review')) return 'narrative_review';
  return 'unknown';
}
export async function retrievePubMed(query: string, options: ClientOptions & { limit?: number; sort?: string } = {}): Promise<RetrievalResult> {
  const get = transport(options, 'pubmed'); const limitations: string[] = [];
  const limit = Math.min(100, Math.max(1, options.limit ?? 20));
  try {
    const search = await (await get(endpoint('esearch.fcgi', { term: query, retmode: 'json', retmax: String(limit), ...(options.sort ? { sort: options.sort } : {}) }))).json();
    if (!Array.isArray(search.esearchresult?.idlist)) throw new Error('Invalid ESearch response');
    const ids = [...new Set<string>(search.esearchresult.idlist.filter((id: unknown) => typeof id === 'string' && /^\d+$/.test(id)))];
    if (!ids.length) return { studies: [], limitations: ['No records retrieved; this does not establish that no studies exist.'] };
    if (Number(search.esearchresult.count) > ids.length) limitations.push('Search limited to a subset of PubMed records.');
    const summaries: Record<string, any> = {};
    try {
      const body = await (await get(endpoint('esummary.fcgi', { id: ids.join(','), retmode: 'json' }))).json();
      Object.assign(summaries, body.result ?? {});
    } catch { limitations.push('ESummary unavailable; metadata may be incomplete.'); }
    let articles = nodes(parseXml('<PubmedArticleSet/>'), 'PubmedArticle');
    try {
      articles = nodes(parseXml(await (await get(endpoint('efetch.fcgi', { id: ids.join(','), retmode: 'xml' }))).text()), 'PubmedArticle');
    } catch { limitations.push('EFetch unavailable; abstracts and publication types are unknown.'); }
    const retrievedAt = timestamp(options);
    const studies: Study[] = ids.map(id => {
      const article = articles.find(a => value(a, 'PMID') === id);
      const summary = summaries[id];
      const title = (article && value(article, 'ArticleTitle')) || summary?.title || `PubMed ${id}`;
      const abstract = article ? nodes(article, 'AbstractText').map(n => n.text.trim()).join('\n') : '';
      const doi = summary?.articleids?.find((x: any) => x.idtype === 'doi')?.value;
      return {
        id: `PMID:${id}`, title, ...(doi ? { doi } : {}), ...(abstract ? { abstract } : {}),
        design: article && nodes(article, 'DescriptorName').some(n => n.text === 'Animals') && !nodes(article, 'DescriptorName').some(n => n.text === 'Humans')
          ? 'animal' : classifyPublicationTypes(article ? nodes(article, 'PublicationType').map(n => n.text) : summary?.pubtype ?? []),
        reference: { sourceId: `PMID:${id}`, sourceUrl: `https://pubmed.ncbi.nlm.nih.gov/${id}/`, excerpt: abstract || (article && value(article, 'ArticleTitle')) || summary?.title || id, retrievedAt },
        limitations: [...(!abstract ? ['Abstract unavailable; study findings are unknown.'] : []), 'Full text not retrieved by PubMed EFetch; full-text criteria remain unknown.']
      };
    });
    return { studies: deduplicateStudies(studies), limitations };
  } catch {
    return { studies: [], limitations: ['PubMed unavailable or response invalid; retrieval is incomplete. Absence of retrieved records is not proof of absence.'] };
  }
}

export async function retrieveClinicalTrials(query: string, options: ClientOptions & { pageToken?: string; limit?: number } = {}): Promise<RetrievalResult> {
  const params = new URLSearchParams({ 'query.term': query, format: 'json', pageSize: String(Math.min(100, Math.max(1, options.limit ?? 20))) });
  if (options.pageToken) params.set('pageToken', options.pageToken);
  try {
    const body = await (await transport(options, 'clinicaltrials')(`https://clinicaltrials.gov/api/v2/studies?${params}`)).json();
    if (!Array.isArray(body.studies)) throw new Error('Invalid API v2 response');
    const studies: Study[] = body.studies.flatMap((record: any) => {
      const p = record.protocolSection; const id = p?.identificationModule?.nctId;
      if (typeof id !== 'string' || !/^NCT\d{8}$/.test(id)) return [];
      const title = p.identificationModule.officialTitle || p.identificationModule.briefTitle || id;
      const abstract = p.descriptionModule?.briefSummary;
      return [{ id, title, design: 'registry' as const, ...(abstract ? { abstract } : {}),
        reference: { sourceId: id, sourceUrl: `https://clinicaltrials.gov/study/${id}`, excerpt: abstract || title, retrievedAt: timestamp(options) },
        limitations: ['Registry record, not a peer-reviewed study. Registration, completion and posted results do not establish efficacy.', 'Protocol details must not be interpreted as observed results.'] }];
    });
    return { studies: deduplicateStudies(studies), limitations: ['Registry search is not exhaustive.'],
      ...(typeof body.nextPageToken === 'string' ? { nextPageToken: body.nextPageToken } : {}) };
  } catch {
    return { studies: [], limitations: ['ClinicalTrials.gov unavailable or response invalid; registry evidence unknown.'] };
  }
}

/** Claim-facing entry point: raw advertising text must pass query integrity first.
 * retrievePubMed remains the low-level API for already constructed search queries.
 */
export async function retrieveClaimPubMed(claimText: string, options: ClientOptions & { limit?: number; productName?: string } = {}): Promise<RetrievalResult & { query?: string }> {
  const plan = literatureQuery(claimText, options.productName);
  if (!plan.query) return { studies: [], limitations: [NO_BIOMEDICAL_ENTITY] };
  const result = await retrievePubMed(plan.query, { ...options, sort: 'relevance' });
  return { ...result, query: plan.query, limitations: [...(plan.background ? [BACKGROUND_LITERATURE] : []), ...result.limitations] };
}
