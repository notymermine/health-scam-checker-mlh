# Public-evidence API-shape test fixtures

The four retained files are handcrafted offline test responses, not live API captures or clinical evidence. PubMed metadata reuses an actual article identifier/title with its abstract deliberately omitted; the trial registry text is synthetic. Never expose these fixtures as actual study results.

`provenance.json` marks each file `synthetic_test`, records its API-shape source and SHA-256, and gives the manifest creation time (not a live retrieval time). `loadEvidenceFixture` verifies these before returning text. Changing a fixture requires explicit review and a matching manifest update. A hash manifest is repository provenance, not a signature or protection against a malicious author who can change both.

The CJASN 2008 Garg article is retained solely as a retrieval/absent-abstract fixture. The project appraisal instrument is Garg et al., JAMA 2005, doi:10.1001/jama.293.10.1223 (PMID 15755945); source citation metadata is not retrieved evidence about the studies being appraised. Tests never request remote sources.
