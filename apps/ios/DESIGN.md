VeriHealth’s spatial design uses pearl white backgrounds, ambient mint and aqua radial gradients, floating white cards, cerulean navigation tiles, and mint action buttons with dark teal text. All colors, rounding, shadows, and font choices are shared in `src/theme.ts`.

Nunito is bundled locally with its SIL Open Font License in `assets/fonts`. Supporting text is larger, controls have generous padding, and primary buttons have a minimum height of 68 points. Native font scaling remains enabled. Information remains labeled in text rather than relying on badge color alone. Blue indicates verified findings, red indicates concerns, and amber or neutral labels retain uncertainty.

The generated lifestyle photograph uses an organic rounded mask. The generated transparent 3D heart is decorative; it does not imply a positive rating. Both images are bundled locally in `assets/images`. Ambient gradients are static, clipped to their background layer, and do not intercept touches. Existing reveal and press animations respect Reduce Motion.

Capture → Analysis → Report → Library remains the navigation flow. The welcome screen includes a labeled sample report. White report cards show concise findings; the full report and per-check views retain every returned source and limitation. Learning resources use large blue tiles, and Library uses a working 2×2 filter grid (all, fully verified, needs review, sample). Reading layouts are bounded on desktop and stack where needed on narrow phones.

Reports save locally through AsyncStorage. Fully verified, non-sample reports save automatically; users can explicitly save other reports. Uploaded images and their URIs are not saved. Saved reports reopen without a thumbnail. Search and filters work together; reports can be removed.

Backend boundaries remain explicit:
- The image endpoint has no URL-analysis contract. The URL field opens an HTTP(S) page so users can capture and import a screenshot.
- The contract has no validated trust-score model. The score card displays “Not rated,” never an invented rating.
- Science bars compare retrieved study and human-trial counts, not quality percentages. Appraisal status remains separate.
- Regulatory counts include only returned manufacturer evidence. FTC totals are unavailable.
- Analysis shows indeterminate activity rather than simulated completion percentages or assertions that disconnected checks ran.
- Share with Doctor opens the device share sheet with findings and source URLs. The user chooses the recipient.

Report reading and accessibility

The full report and per-check screens share `CheckReport`, `KeyTakeaways`, `EvidenceSource`, and `reportStyles`. Clinical findings show exactly three short takeaways. Original excerpts are collapsed initially behind a 72-point pill control with a large chevron, an explicit expanded state, keyboard focus styling, and an associated content region. Non-clinical source excerpts use the same disclosure pattern. Every source and limitation is retained.

Report reading text is at least 18 points, with 20-point takeaway text and a 7:1 contrast target for body text, dates and badge labels. Headings have larger vertical margins, and source cards sit directly in the reading column rather than inside another padded card. Status badges use inset bevels and textual labels. The Back control and decorative profile area are 52×52 points; the profile remains decorative rather than exposing an unimplemented account action.

Live AI takeaways are generated on the API server with the existing text-model providers. Each response must contain three distinct short points citing returned source IDs. Invalid output or provider failure falls back to labeled record facts without changing clinical status or claiming an appraisal. The sample preview uses clearly labeled AI-authored demonstration copy. Direct review links: `/report?preview=1` and `/check/clinical?preview=1`; these do not replace an active real scan.
