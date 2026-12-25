import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  retrievePubMed, retrieveClinicalTrials, deduplicateStudies, matchClaimToStudy,
  assessClinicalEvidence, evaluateGarg, gargCriteria, GARG_BASIS, loadEvidenceFixture
} from '../dist/medical/index.js';

// A missing injection must fail locally, never use the network.
globalThis.fetch = async () => { throw new Error('Live network disabled in offline tests'); };

const fixture = async name => (await loadEvidenceFixture(name)).text;
const now = () => new Date('2026-11-07T12:00:00.000Z');
// Synthetic in-memory paper, not a citation. Never used by a live application.
const claim = { population: 'adults with insomnia', intervention: 'FixtureIngredient', comparator: 'placebo', outcome: 'sleep quality', formulation: 'capsule', dose: '10 mg oral daily for 4 weeks' };
function paper(result = 'Sleep quality improved with FixtureIngredient.') {
  const text = `${Object.values(claim).join('; ')}. ${result}`;
  const reference = { sourceId: 'offline-fixture:paper', sourceUrl: 'https://example.invalid/offline-fixture/paper', excerpt: text, retrievedAt: now().toISOString() };
  const study = { id: reference.sourceId, title: 'Synthetic paper', design: 'rct', abstract: text, reference, limitations: ['Offline synthetic fixture, not real evidence.'] };
  const extraction = { dimensions: Object.fromEntries(Object.entries(claim).map(([k, value]) => [k, { value, evidence: { ...reference, excerpt: value } }])), result: { direction: 'benefit', evidence: { ...reference, excerpt: result } } };
  return { study, extraction };
}
function pubmedFetch(overrides = {}) {
  const calls = [];
  const fetch = async url => {
    calls.push(url); const path = new URL(url).pathname.split('/').at(-1);
    if (overrides[path]) return overrides[path](url);
    const file = { 'esearch.fcgi': 'search.json', 'esummary.fcgi': 'summary.json', 'efetch.fcgi': 'pubmed.xml' }[path];
    assert.ok(file, `Unexpected network target ${url}`);
    return new Response(await fixture(file));
  };
  return { fetch, calls };
}

test('PubMed calls ESearch, ESummary, EFetch with encoded query; missing abstract/full text are unknown', async () => {
  const { fetch, calls } = pubmedFetch();
  const result = await retrievePubMed('vitamin C & sleep', { fetch, now });
  assert.equal(calls.length, 3); assert.equal(new URL(calls[0]).searchParams.get('term'), 'vitamin C & sleep');
  assert.equal(result.studies.length, 1);
  const s = result.studies[0]; assert.equal(s.id, 'PMID:18178771');
  assert.equal(s.abstract, undefined); assert.equal(s.fullText, undefined);
  assert.ok(s.limitations.some(l => /Abstract unavailable/.test(l)));
  assert.equal(s.reference.retrievedAt, now().toISOString());
  const q = evaluateGarg({ ...s, design: 'rct' });
  assert.ok(q.studyQuality.criteria.every(c => c.judgment === 'unknown'));
  assert.equal(q.studyQuality.totalScore, null);
  assert.ok(q.limitations.some(l => /Full text unavailable/.test(l)));
});

test('PubMed abstract parser handles inline tags, entities and multiple sections', async () => {
  const xml = '<PubmedArticleSet><PubmedArticle><MedlineCitation><PMID>18178771</PMID><Article><ArticleTitle>A &amp; B</ArticleTitle><Abstract><AbstractText>A <i>small</i> trial.</AbstractText><AbstractText>No benefit &#38; uncertainty.</AbstractText></Abstract><PublicationTypeList><PublicationType>Randomized Controlled Trial</PublicationType></PublicationTypeList></Article></MedlineCitation></PubmedArticle></PubmedArticleSet>';
  const { fetch } = pubmedFetch({ 'efetch.fcgi': async () => new Response(xml) });
  const s = (await retrievePubMed('test', { fetch, now })).studies[0];
  assert.equal(s.abstract, 'A small trial.\nNo benefit & uncertainty.'); assert.equal(s.design, 'rct');
});

test('PubMed partial and complete failures abstain without treating empty retrieval as proof of absence', async () => {
  const { fetch } = pubmedFetch({ 'efetch.fcgi': async () => new Response('Unavailable', { status: 503 }) });
  const result = await retrievePubMed('test', { fetch, now });
  assert.equal(result.studies.length, 1); assert.equal(result.studies[0].abstract, undefined);
  assert.match(result.limitations.join(' '), /EFetch unavailable/);
  const failed = await retrievePubMed('test', { fetch: async () => { throw new Error('offline'); } });
  assert.equal(failed.studies.length, 0); assert.match(failed.limitations.join(' '), /not proof/);
});

test('duplicate papers collapse by PMID and normalized DOI', () => {
  const { study } = paper();
  assert.equal(deduplicateStudies([study, study]).length, 1);
  assert.equal(deduplicateStudies([{ ...study, doi: '10.123/example' }, { ...study, id: 'other', doi: 'https://doi.org/10.123/EXAMPLE' }]).length, 1);
});

test('API v2 registry records never become study support or Garg-applicable evidence', async () => {
  let request;
  const r = await retrieveClinicalTrials('sleep & herb', { now, pageToken: 'previous', fetch: async url => { request = new URL(url); return new Response(await fixture('trials.json')); } });
  assert.equal(request.pathname, '/api/v2/studies'); assert.equal(request.searchParams.get('query.term'), 'sleep & herb');
  assert.equal(request.searchParams.get('pageToken'), 'previous'); assert.equal(r.nextPageToken, 'next-offline-page');
  assert.equal(r.studies[0].design, 'registry'); assert.equal(evaluateGarg(r.studies[0]).status, 'not_applicable');
  assert.equal(matchClaimToStudy(claim, r.studies[0], { dimensions: {} }).conclusion, 'not_supporting');
  const fail = await retrieveClinicalTrials('x', { fetch: async () => new Response('{}') });
  assert.equal(fail.studies.length, 0); assert.match(fail.limitations[0], /unknown/);
});

test('all six source-backed dimensions and observed benefit required for support', () => {
  const { study, extraction } = paper();
  assert.equal(matchClaimToStudy(claim, study, extraction).conclusion, 'supporting');
  for (const d of ['population', 'intervention', 'comparator', 'outcome', 'formulation', 'dose']) {
    const changed = structuredClone(extraction);
    changed.dimensions[d].value = d === 'dose' ? '20 mg oral daily for 4 weeks' : 'different dimension';
    const changedStudy = { ...study, abstract: study.abstract + ' ' + changed.dimensions[d].value };
    changed.dimensions[d].evidence.excerpt = changed.dimensions[d].value;
    const result = matchClaimToStudy(claim, changedStudy, changed);
    assert.equal(result.dimensions[d].status, 'mismatch'); assert.equal(result.conclusion, 'not_supporting');
    delete changed.dimensions[d];
    assert.equal(matchClaimToStudy(claim, study, changed).dimensions[d].status, 'unknown');
  }
});

test('unclear dosage, absent claim dimensions and ungrounded excerpts never silently match', () => {
  const { study, extraction } = paper();
  for (const dose of ['unknown', '10 mg', '10 mg daily', '10 mg oral daily']) {
    assert.equal(matchClaimToStudy({ ...claim, dose }, study, extraction).dimensions.dose.status, 'unknown');
  }
  assert.equal(matchClaimToStudy({}, study, extraction).conclusion, 'unknown');
  extraction.dimensions.population.evidence.excerpt = 'Invented passage';
  assert.equal(matchClaimToStudy(claim, study, extraction).dimensions.population.status, 'unknown');
});

test('negated results contradict even when an extractor incorrectly calls them benefit', () => {
  for (const sentence of ['Sleep quality did not improve.', 'Sleep quality was not improved.', 'No difference in sleep quality was found.', 'There was no significant improvement in sleep quality.', 'FixtureIngredient failed to improve sleep quality.']) {
    const { study, extraction } = paper(sentence);
    assert.equal(matchClaimToStudy(claim, study, extraction).conclusion, 'contradictory');
    assert.equal(assessClinicalEvidence(claim, [study, study], { [study.id]: extraction }).finding.status, 'concern');
  }
});

test('contradiction is not averaged away by positive studies', () => {
  const a = paper('Sleep quality did not improve.'); const b = paper(); b.study.id = 'positive';
  const result = assessClinicalEvidence(claim, [a.study, b.study], { [a.study.id]: a.extraction, positive: b.extraction });
  assert.equal(result.finding.status, 'concern'); assert.equal(result.matches.length, 2);
  assert.equal(assessClinicalEvidence(claim, [], {}).finding.status, 'insufficient_evidence');
});

test('Garg 2005 applies only to prospective controlled trials with the corrected citation', () => {
  const { study } = paper();
  for (const design of ['systematic_review', 'meta_analysis', 'observational', 'in_vitro', 'animal', 'case_report', 'narrative_review', 'registry', 'unknown']) {
    const q = evaluateGarg({ ...study, design });
    assert.equal(q.status, 'not_applicable'); assert.deepEqual(q.studyQuality.criteria, []);
    assert.equal(q.studyQuality.totalScore, null); assert.deepEqual(q.reportingQuality, []); assert.deepEqual(q.riskOfBias, []);
  }
  for (const design of ['rct', 'cluster_rct', 'prospective_controlled_trial']) {
    const q = evaluateGarg({ ...study, design }); assert.equal(q.status, 'evaluated');
    assert.equal(q.studyQuality.criteria.length, 5); assert.equal(q.studyQuality.totalScore, null);
    assert.match(q.scope, /adaptation.*uncertainty/);
  }
  assert.equal(GARG_BASIS.sourceId, 'PMID:15755945');
  assert.equal(GARG_BASIS.doi, '10.1001/jama.293.10.1223');
  assert.match(GARG_BASIS.citation, /Garg AX, Adhikari NK, McDonald H/);
  assert.doesNotMatch(GARG_BASIS.citation, /CJASN|Hackam/);
});

function qualityFixture() {
  const { study } = paper();
  const fullText = 'OFFLINE SYNTHETIC METHODS: Practices were randomly allocated. Baseline groups were similar. Outcomes were objectively measured. Follow-up was 95%. Analysis accounted for clustering. A power calculation was reported.';
  const fullStudy = { ...study, design: 'cluster_rct', fullText };
  const evidence = [{ ...study.reference, excerpt: fullText }];
  const item = judgment => ({ judgment, reason: 'Source-backed synthetic reviewer assessment.', evidence });
  const criteria = {
    treatment_allocation: item('random'), unit_of_allocation: item('practice_or_other_cluster'),
    baseline_differences: item('absent_or_statistically_adjusted'), outcome_objectivity: item('objective_or_blinded_subjective'),
    completeness_of_follow_up: item('above_90_percent'),
  };
  return { fullStudy, item, criteria };
}

test('all five Garg category mappings implement 0/1/2, including the 90% boundary', () => {
  const { fullStudy, item } = qualityFixture();
  const expected = {
    treatment_allocation: [['random', 2], ['quasi_random', 1], ['selected_concurrent_controls', 0]],
    unit_of_allocation: [['practice_or_other_cluster', 2], ['physician', 1], ['patient', 0]],
    baseline_differences: [['absent_or_statistically_adjusted', 2], ['present_unadjusted', 1], ['not_reported', 0]],
    outcome_objectivity: [['objective_or_blinded_subjective', 2], ['unblinded_subjective_clearly_defined', 1], ['unblinded_subjective_poorly_defined', 0]],
    completeness_of_follow_up: [['above_90_percent', 2], ['from_80_through_90_percent', 1], ['below_80_percent_or_not_described', 0]],
  };
  assert.deepEqual(Object.keys(gargCriteria), Object.keys(expected));
  for (const [criterion, ratings] of Object.entries(expected)) for (const [judgment, score] of ratings) {
    const q = evaluateGarg(fullStudy, { criteria: { [criterion]: item(judgment) } });
    const result = q.studyQuality.criteria.find(c => c.criterion === criterion);
    assert.equal(result.score, score); assert.equal(result.judgment, judgment);
    assert.equal(q.studyQuality.totalScore, null); // four other unknowns, not zeroes
  }
});

test('Garg total excludes separate reporting and bias judgments, and preserves uncertainty', () => {
  const { fullStudy, item, criteria } = qualityFixture();
  const q = evaluateGarg(fullStudy, { criteria, reporting: { clustering_adjustment: item('reported'), power_calculation: item('not_reported') }, riskOfBias: { selection: item('high') }, interventionContext: item('other') });
  assert.equal(q.studyQuality.totalScore, 10); assert.equal(q.studyQuality.maximumScore, 10);
  assert.equal(q.reportingQuality.find(c => c.criterion === 'power_calculation').judgment, 'not_reported');
  assert.equal(q.riskOfBias.find(c => c.domain === 'selection').judgment, 'high');
  assert.equal(q.adaptation, 'other_intervention_adaptation');
  assert.match(q.limitations.join(' '), /uncertain/); assert.equal(q.probability, undefined);
  const cdss = evaluateGarg(fullStudy, { criteria, interventionContext: item('cdss') });
  assert.equal(cdss.adaptation, 'original_cdss_context');
  const missing = structuredClone(criteria); delete missing.treatment_allocation;
  assert.equal(evaluateGarg(fullStudy, { criteria: missing }).studyQuality.totalScore, null);
  const unknown = evaluateGarg(fullStudy, { criteria: { ...criteria, treatment_allocation: item('unknown') } });
  assert.equal(unknown.studyQuality.criteria[0].score, null); assert.equal(unknown.studyQuality.totalScore, null);
  assert.equal(unknown.studyQuality.criteria[0].reason, item('unknown').reason);
});

test('unsupported or invalid quality judgments remain unknown, including reporting and bias', () => {
  const { fullStudy, item, criteria } = qualityFixture();
  for (const bad of [{ ...item('random'), evidence: [{ ...item('random').evidence[0], excerpt: 'invented methods' }] }, item('invalid'), { ...item('random'), evidence: [] }]) {
    const q = evaluateGarg(fullStudy, { criteria: { ...criteria, treatment_allocation: bad } });
    assert.equal(q.studyQuality.criteria[0].judgment, 'unknown'); assert.equal(q.studyQuality.totalScore, null);
  }
  const bad = { ...item('reported'), evidence: [] };
  const q = evaluateGarg(fullStudy, { reporting: { clustering_adjustment: bad }, riskOfBias: { selection: { ...bad, judgment: 'low' } } });
  assert.equal(q.reportingQuality[0].judgment, 'unknown'); assert.equal(q.riskOfBias[0].judgment, 'unclear');
  const individual = evaluateGarg({ ...fullStudy, design: 'rct' }, { criteria: { unit_of_allocation: item('patient') } });
  assert.equal(individual.reportingQuality[0].judgment, 'not_applicable');
});

test('a title or unrelated negation cannot supply an observed contradictory result', () => {
  const { study, extraction } = paper('Sleep quality improved. It did not increase nausea.');
  assert.equal(matchClaimToStudy(claim, study, extraction).conclusion, 'supporting');
  const titleOnly = { ...study, title: study.abstract, abstract: undefined };
  assert.equal(matchClaimToStudy(claim, titleOnly, extraction).conclusion, 'unknown');
});

test('dimension value must itself occur in the supporting excerpt', () => {
  const { study, extraction } = paper();
  extraction.dimensions.population.value = 'children';
  const result = matchClaimToStudy({ ...claim, population: 'children' }, study, extraction);
  assert.equal(result.dimensions.population.status, 'unknown'); assert.equal(result.conclusion, 'unknown');
});

test('animal-only indexing overrides a nominal RCT publication type', async () => {
  const xml = '<PubmedArticleSet><PubmedArticle><MedlineCitation><PMID>18178771</PMID><Article><ArticleTitle>Synthetic animal fixture</ArticleTitle><PublicationTypeList><PublicationType>Randomized Controlled Trial</PublicationType></PublicationTypeList></Article><MeshHeadingList><MeshHeading><DescriptorName>Animals</DescriptorName></MeshHeading></MeshHeadingList></MedlineCitation></PubmedArticle></PubmedArticleSet>';
  const { fetch } = pubmedFetch({ 'efetch.fcgi': async () => new Response(xml) });
  const s = (await retrievePubMed('test', { fetch, now })).studies[0];
  assert.equal(s.design, 'animal'); assert.equal(evaluateGarg(s).status, 'not_applicable');
});

test('incomplete references are excluded from finding evidence', () => {
  const { study } = paper();
  study.reference = { sourceId: 'unverified', retrievedAt: now().toISOString() };
  const result = assessClinicalEvidence(claim, [study], {});
  assert.equal(result.finding.status, 'insufficient_evidence'); assert.deepEqual(result.finding.evidence, []);
  assert.match(result.finding.limitations.join(' '), /Incomplete source references/);
});


test('outcome negation is clause-scoped and must govern the outcome predicate', () => {
  for (const sentence of [
    'Sleep quality improved significantly, with no significant adverse effects.',
    'Sleep quality improved significantly; no significant adverse effects were observed.',
    'Sleep quality improved significantly and no significant adverse effects were observed.',
    'Sleep quality improved significantly but nausea did not improve.',
    'Sleep quality improved significantly with no significant adverse effects.',
  ]) {
    const { study, extraction } = paper(sentence);
    assert.equal(matchClaimToStudy(claim, study, extraction).conclusion, 'supporting', sentence);
    extraction.result.direction = 'unknown';
    assert.equal(matchClaimToStudy(claim, study, extraction).conclusion, 'unknown');
  }
  for (const sentence of [
    'Sleep quality did not improve significantly.',
    'No significant improvement in sleep quality was observed.',
    'Nausea improved, but sleep quality did not improve significantly.',
    'Sleep quality was not significantly improved; adverse effects were reduced.',
  ]) {
    const { study, extraction } = paper(sentence);
    assert.equal(matchClaimToStudy(claim, study, extraction).conclusion, 'contradictory', sentence);
    extraction.result.direction = 'unknown';
    assert.equal(matchClaimToStudy(claim, study, extraction).conclusion, 'unknown');
    extraction.result.direction = 'benefit'; delete extraction.dimensions.outcome;
    assert.equal(matchClaimToStudy(claim, study, extraction).conclusion, 'unknown');
  }
});

const directOutcomeRegressions = [
  ['Sleep quality showed no significant improvement.', 'contradictory'],
  ['Sleep quality did not differ significantly between groups.', 'contradictory'],
  ['Sleep quality improved significantly, with no significant adverse effects.', 'supporting'],
  ['Sleep quality did not improve significantly.', 'contradictory'],
  ['No significant improvement in sleep quality was observed.', 'contradictory'],
];
for (const [sentence, benefitConclusion] of directOutcomeRegressions) {
  for (const direction of ['benefit', 'no_benefit', 'harm', 'unknown']) {
    test(`direct outcome regression (${direction}): ${sentence}`, () => {
      const { study, extraction } = paper(sentence);
      extraction.result.direction = direction;
      const expected = direction === 'unknown' ? 'unknown' : direction === 'benefit' ? benefitConclusion : 'contradictory';
      assert.equal(matchClaimToStudy(claim, study, extraction).conclusion, expected);
      const assessment = assessClinicalEvidence(claim, [study], { [study.id]: extraction });
      assert.equal(assessment.matches[0].conclusion, expected);
      assert.equal(assessment.finding.status, expected === 'contradictory' ? 'concern' : 'insufficient_evidence');
      delete extraction.dimensions.outcome;
      assert.equal(matchClaimToStudy(claim, study, extraction).conclusion, 'unknown');
    });
  }
}

test('claim-facing retrieval skips non-biomedical advertising without transport', async () => {
  const { retrieveClaimPubMed } = await import('../dist/medical/retrieval.js');
  const result = await retrieveClaimPubMed('Ride the giant Ferris wheel downtown, tickets $12', { fetch: () => assert.fail('No query permitted') });
  assert.deepEqual(result.studies, []);
  assert.deepEqual(result.limitations, ['no biomedical entity identified; literature retrieval not applicable']);
});

test('claim-facing retrieval uses ingredient boundaries and labels condition-only failures', async () => {
  const { retrieveClaimPubMed } = await import('../dist/medical/retrieval.js');
  let query;
  const fetch = async url => { query = new URL(url).searchParams.get('term'); throw new Error('offline'); };
  const ingredient = await retrieveClaimPubMed('APOAEQUORIN for memory loss', { fetch });
  assert.equal(query, 'apoaequorin AND (memory loss)');
  assert.deepEqual(ingredient.studies, []);
  const background = await retrieveClaimPubMed('insomnia', { fetch });
  assert.ok(background.limitations.includes('background literature, not direct evidence for this product'));
  assert.match(background.limitations.join(' '), /not proof of absence/);
  const unknown = await retrieveClaimPubMed('zincification and cbdtown', { fetch: () => assert.fail('No substring guesses') });
  assert.equal(unknown.query, undefined);
});
