# Product research agent

The scan no longer looks for a health claim in the image. Product name, label and ingredients
are rarely all visible in an ad. Instead, `POST /api/scan` researches the product online and
feeds the three checks with clean, verified search keys. Code: `apps/api/src/research/`.

## Pipeline

| Step | What happens | Who decides | Typical time |
|---|---|---|---|
| 1. Identify | Gemini `gemini-flash-lite-latest` reads brand, product line, variant, form, seller and all visible text from the image. The brand must appear in the text it transcribed. | model, rule-checked | 1.5–2.5 s (free tier, up to ~10 s at busy times) |
| 2. Search | Exa runs 3 queries built by rule (quoted brand + a product word), plus 1 regulator search on fda.gov and ftc.gov, in parallel. | rules | 0.2–2.4 s |
| 3. Filter | A page is kept only if it names the brand as whole words AND a product anchor (line, variant, form). Regulator pages must name the brand or a confirmed maker. Pages are classed official, regulator, retailer, news or other; at most 2 per domain and 8 read. | rules | <10 ms |
| 4. Legal text | A search limited to the official domain finds its terms and privacy pages. Firecrawl reads the official product page whole, footer included; a direct read is the fallback, and a site that refuses automated reads is skipped. | rules | 0.2–4 s |
| 5. Extract | Two focused passes in parallel. **Identity** reads official, legal and two retailer pages: maker, address, category, warnings, regulatory actions. **Composition** reads product listings: ingredients and variants. Every value must carry a source id and an exact quote. Groq `openai/gpt-oss-120b`, falling back to Gemini. A label-image read runs alongside. | model | 4–7 s |
| 6. Rules | Legal wording ("owned and operated by X, Inc.", "X, Inc and its wholly owned subsidiaries"), the supplement statement or FDA disclaimer, and printed ingredient lists are read by pattern, with exact quotes. | rules | <10 ms |
| 7. Verify | A value is dropped unless its quote is on the cited page and the value is in its quote. It is "confirmed" only if the official site or a regulator states it, or 2+ domains agree. The brand itself is never the maker. Makers are merged across suffixes, ingredient names normalised. | rules | <10 ms |
| 7b. FDA listing | For a drug, openFDA's NDC directory is searched by brand + variant and narrowed to the confirmed maker as labeler, the active and its strength, the form and the pack size printed on the image. If every fitting listing shares one marketing category, the FDA check gets one exact record; otherwise it gets the name and reports the conflict. The listing also settles the category (OTC or prescription drug) and fills in actives the pages didn't give. | rules | 0.1–0.9 s |
| 8. Keys | **FDA check:** brand + declared category. **Recalls:** brand, brand + line, and the confirmed firm (searched as `recalling_firm`). **Clinical:** botanical actives by scientific name (kanna → *Sceletium tortuosum*), else other distinctive actives, never everyday nutrients first. | rules | — |

Each scan makes 5 Exa calls (about $0.035), up to 1 Firecrawl call, and 3–4 free-tier model
calls. Regulator documents that name the brand or maker are added to the Manufacturer
Complaints card. An enforcement-looking one (order, judgment, warning letter) raises the card to
"concern"; none ever lowers it.

## What worked best, and what didn't

- **Queries built by rule, not by the model.** The model's own queries were all-caps and
  unquoted. A quoted brand plus a product word stopped "Ferris wheel" matching amusement rides.
- **Whole-word name matching.** "Tre House" never matches "TreeHouse Foods" or "Tre Housewares".
  A manual search fell into this trap; the filter doesn't.
- **Rules first for legal facts.** One long extraction prompt over 12 pages found the maker and
  category in some runs and not others. Pattern rules over the brand's own legal text, plus two
  smaller extraction passes, made all three stable across runs.
- **Reading the footer.** Exa strips page footers, where brands state the legal entity and the
  "dietary supplement" line. Exa's own search of the official domain recovers the terms and
  privacy pages. Firecrawl recovers the footer itself.
- **Botanical-only clinical keys.** Searching "kanna OR L-theanine OR piperine" returned 10+
  trials about L-theanine. Searching *Sceletium tortuosum* alone returned kanna's own 4 human
  trials.
- **The label image** gives amounts when the brand shows a Supplement Facts panel (Prevagen:
  apoaequorin 10 mg, vitamin D3 50 mcg). Ferris Wheel shows none; its image named "ingredients"
  is a marketing graphic, and the vision model correctly declines it.
- **Models:** `gemini-flash-lite-latest` reads images in about 1–2 s; the full `gemini-flash-latest`
  took over 60 s on the free tier. `openai/gpt-oss-120b` on Groq extracts in under 1 s when not
  rate-limited; Gemini covers when it is.
- **Not usable yet:** Google Cloud Vision web detection (reverse image search) needs billing
  enabled on the Google Cloud project; it returns HTTP 403 until then. Text reading now falls
  through to Gemini when Vision fails, instead of failing.

## Scorecard (`npm run eval`)

The baselines are in `scripts/fixtures/`: the facts a manual search found, with citations.

| Case | Brand | Maker | Category | Actives | Other | Variants | Wrong-company facts | Beyond baseline | Time |
|---|---|---|---|---|---|---|---|---|---|
| Ferris Wheel screenshot, run 1 | ✓ | FW Wellness, Inc | ✓ supplement | 12/12 | 6/6 | 4/4 | 0 | — | 10.9 s |
| Ferris Wheel screenshot, run 2 | ✓ | FW Wellness, Inc | ✓ supplement | 12/12 | 6/6 | 4/4 | 0 | — | 7.8 s |
| Tylenol Extra Strength screenshot (3 runs) | ✓ | Kenvue Brands LLC | ✓ OTC drug, monograph M013 | acetaminophen 500 mg | — | — | 0 | 8 matching FDA listings (225-count) | 6–9 s |
| Prevagen (made-up ad) | ✓ | Quincy Bioscience, LLC | ✓ supplement | 1/1 | — | — | 0 | 2 amounts; FTC order and judgment found | 4.8 s |

The manual baseline for Ferris Wheel took 3 web searches and a page read. On the way, it pulled
in TreeHouse Foods, an unrelated company. The agent matched every fact, cited each one, made
no such mix-up, and handed the checks firm-level and scientific-name search keys.

## Tylenol: faults found and fixed (2026-11-08)

The manual check: all 29 FDA listings named "Tylenol Extra Strength" are OTC monograph M013,
acetaminophen 500 mg, and 8 of Kenvue's come in 225-count packs. Of the four recalls naming
Tylenol, one is Kenvue's: the 24-caplet bottle, which isn't this pack. The other three are a
wholesaler's and two stores' own stock.

| Card | Before | Cause | After |
|---|---|---|---|
| FDA | "Unverified: results truncated" | Only "Tylenol" was sent: 100+ listings | "OTC monograph M013", from Kenvue's own listing, with what monograph means |
| Complaints | "Flagged" | Any recall naming Tylenol counted, including a wholesaler's rodent recall and the 24-count pack. A 2010 warning-letter reply, an FDA consumer tip and a label counted as enforcement | Maker's recalls of this pack only. Other packs and other firms' stock are explained. Only enforcement documents from the last 5 years raise the card |
| Clinical | Newest papers merely mentioning acetaminophen | PubMed lists newest first | Title or major-topic search, and the card says FDA's monograph covers its labeled uses |
| Research | "Coated Tablets", no category, ingredient missing in some runs | Model-only extraction; sibling pages' doses (325 mg) | Product-page titles ranked against the box text, footer and Drug Facts rules, image dose wins |

## Open items

- Enable billing on the Google Cloud project to try Vision web detection (reverse image search)
  as an extra way to find the product's pages.
- Exa and Firecrawl are paid per call. Keep the 5-search budget, and cache by brand if scans repeat.
- Extraction accuracy depends on free-tier models; the rules and verification limit the damage
  but don't remove it.
