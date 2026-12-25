# Shared Company Database: Governance, Privacy & Retention Policy

> **STATUS: PENDING TEAM REVIEW & EXPLICIT SIGN-OFF**  
> **DATABASE CONNECTION: DISABLED BY DEFAULT (`COMPANY_DB_ENABLED = False`)**

This policy governs the proposed shared company database for the Health Scam Checker. To protect user privacy and prevent unauthorized data persistence, the database remains strictly disconnected until formal approval.

---

## 1. Scope of Data: What Needs to Be Stored

### Permitted Data (Minimal De-Identified Finding Records Only)
* **Brand / Company Name**: e.g., "VitaMiracle Labs"
* **Product Claim String**: The extracted text claim (e.g., "Berberine eliminates visceral fat in 14 days")
* **Aggregated Check Findings**:
  * Check 1: Corporate transparency status
  * Check 2: Regulatory enforcement citations (FDA/FTC public URLs)
  * Check 3: Scientific literature synthesis status (`INSUFFICIENT_EVIDENCE`, `CONTRADICTED`, etc.) and associated PMIDs / NCT IDs
* **Timestamp of Assessment**
* **Version of Verification Contract**

### Strictly Prohibited Data (Zero Persistence)
* **NO Raw Screen Captures / Images**: Frames captured during screen analysis are processed in-memory in volatile RAM and immediately discarded.
* **NO Audio Streams / Recordings**: Audio buffers are transcribed in-memory and zeroed out.
* **NO User Identifiers**: No IP addresses, device serials, browser cookies, browsing history, or user account IDs.
* **NO Patient-Specific Health Context**: No user medical history, symptoms, or queries.

---

## 2. User Consent Requirements

* **Explicit Opt-In Required**: Persistence of community-aggregated findings requires unambiguous, affirmative opt-in consent by the user prior to transmission.
* **No Dark Patterns**: The default state is local-only evaluation. Declining community contribution does not degrade local analysis or evidence retrieval.
* **Clear Notice**: "Contribute de-identified claim finding to community database? No video or audio is stored."

---

## 3. Data-Access Permissions & Role-Based Access (RBAC)

* **Public Read Access**: Aggregated finding summaries (company name, claim, scientific status, citations) may be published via read-only public API for consumer protection.
* **Write Access**: Authenticated client applications with rate limiting and automated content sanitization filters.
* **Administrative Access**: Designated project security leads only; multi-factor authentication required for any record modification.

---

## 4. Retention & Deletion Policies

* **Claim Retention Window**: Findings are retained for a maximum of 180 days, after which automated scheduled jobs refresh or purge stale records.
* **Right to Erasure / Deletion Requests**: Any entity or user may request record review or removal via an automated deletion API endpoint.
* **Ephemeral Cache**: Local client cache TTL is set to 24 hours.

---

## 5. Aggregation & Anonymization Architecture

* Project needs can be 100% satisfied through **one-way hashed claim clustering** (e.g. `SHA-256(normalized_claim_text)`) and aggregated finding counters.
* No raw browsing session graphs or user traversal histories are ever recorded.

---

## 6. Implementation Guardrail

In the codebase, `COMPANY_DB_ENABLED` must remain `False`. Any attempt to connect or persist data without team sign-off raises `RuntimeError("Shared company database is currently disabled pending team approval.")`.
