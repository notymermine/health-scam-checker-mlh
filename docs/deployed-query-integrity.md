# Deployed clinical query integrity

The authoritative TypeScript source is `src/medical/`. Vercel's `app/` deployment imports the committed copy at `app/packages/medical-evidence/dist/medical/`.

After medical source changes, run `npm run build:deployed-medical` at repository root and commit the generated deployment artifacts. This compiles TypeScript and copies its medical output; do not edit compiled files by hand.

The deployed clinical path calls `retrieveClaimPubMed` with claim text, never the product-name field. Its conservative vocabulary follows the Python extractor from PR #13, adding apoaequorin and flu/influenza. Unrecognized ingredients or conditions abstain rather than guessing names or constructing broad fallback queries. A recognized ingredient is a search entity, not proof that a paper studies the advertised product.

No recognized biomedical entity means zero literature requests and the label `no biomedical entity identified; literature retrieval not applicable`. Condition-only searches carry `background literature, not direct evidence for this product`, including on empty or failed retrieval. The existing low-level `retrievePubMed` API remains available for explicitly constructed queries.

Retrieval supplies no curated extraction and never upgrades a finding solely because papers were found. Existing clinical matching and the frozen contract are unchanged.

Validation against main `8063bbbfcb01c6f5f59abae14bd0fbc29a0a797e`:
- Host Vitest baseline: 67 passed (the brief expected 88); after: 72 passed.
- Medical/capture package Node tests: 56 before, 58 after.
- Python: `python3 -m unittest discover -s tests`: 33 before and after. Bare discovery at repository root finds zero tests.
- Ferris-wheel regression first failed with one request to ESearch with `term=Ferris Wheel`; after the fix it makes zero requests and abstains.
- Existing recorded PubMed responses exercise successful apoaequorin retrieval without upgrading the finding; injected network failures exercise honest abstention. These are offline tests, not live-evaluation results.
- Host TypeScript/Vite build passes.

Production and preview live evaluations remain separate verification requirements. This environment initially denied access to Vercel hosts at its outbound proxy; no live result is inferred from an offline test.

## Current-main reconciliation after PR creation

While this PR was open, main advanced to `3e8b1932f0e44274d416055dcffd8095cccea170` (PR #14 recall food/supplement coverage). That main was merged into this branch without conflicts. A detached current-main checkout passes 70 host tests; this branch passes 75. Package tests remain 58 and Python tests remain 33; the host production build passes. No recall changes originate in this PR.

Vercel created deployment `dpl_6cQPkR3chvX4sLyH5rfGieBHziDi` for the initial fix commit, but marked it BLOCKED before building: GitHub could not associate the configured commit-author email with an account, preventing the team-access check. The required live preview outputs are therefore unavailable. Resolve the author/account linkage and environment domain access, then deploy the PR head with `LIVE_LOOKUPS=1` and evaluate both public inputs.
