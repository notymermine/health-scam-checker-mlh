import type { EvidenceReference, ScanSource, VeriHealthScan } from "./types";

const SAMPLE_NOTE = "Sample data for previewing the app. No lookup was made.";

function sampleEvidence(sourceId: string, excerpt: string): EvidenceReference {
  return {
    sourceId: `sample:${sourceId}`,
    excerpt,
    retrievedAt: new Date().toISOString(),
  };
}

/**
 * What the dashboard shows until the scan engines are connected. It is always
 * flagged `processing.mock`, so the app labels it "Sample data".
 */
export function sampleScan(source: ScanSource): VeriHealthScan {
  const now = new Date().toISOString();
  return {
    scanId: `sample-${Date.now()}`,
    createdAt: now,
    source,
    capturedClaims: [
      {
        claimId: "clm_sample_01",
        text: "Clinically proven to reverse memory loss in 14 days",
        language: "en",
        productName: "Natural Wellness Supplement",
        sourceType: source === "screenshot" ? "screen" : "image",
      },
    ],
    claimStatus: { clm_sample_01: "exact" },
    product: {
      name: "Natural Wellness Supplement",
      certainty: "exact",
      declaredCategory: "dietary_supplement",
    },
    regulatoryCheck: {
      status: "concern",
      summary: "Dietary supplement. Claims have not been evaluated by the FDA.",
      evidence: [
        sampleEvidence(
          "label",
          "“These statements have not been evaluated by the Food and Drug Administration.”",
        ),
      ],
      limitations: [
        SAMPLE_NOTE,
        "Supplement classification comes from the product's own label.",
      ],
      details: { jurisdiction: "US", classification: "dietary_supplement" },
    },
    complaintsCheck: {
      status: "concern",
      summary:
        "Recall records on file for this manufacturer, one still ongoing.",
      evidence: [
        sampleEvidence("recall-1", "Recall (ongoing): undeclared ingredient."),
        sampleEvidence(
          "recall-2",
          "Recall (terminated): labeling did not match contents.",
        ),
      ],
      limitations: [SAMPLE_NOTE, "Absence of records is not proof of safety."],
    },
    clinicalEvidenceCheck: {
      status: "insufficient_evidence",
      summary: "No peer-reviewed human clinical trials match this formulation.",
      evidence: [
        sampleEvidence(
          "pubmed",
          "6 studies found: 4 animal or lab studies, 2 reviews, 0 human trials.",
        ),
      ],
      limitations: [
        SAMPLE_NOTE,
        "Garg appraisal needs reviewer input and was not performed.",
      ],
    },
    clinicalSummary: {
      studiesFound: 6,
      humanTrials: 0,
      appraised: false,
      takeaways: {
        origin: "ai",
        // AI-authored demonstration copy; the whole scan and this module are labeled sample data.
        points: [
          {
            text: "These sample search results contain six records: four animal or laboratory studies and two reviews.",
            sourceIds: ["sample:pubmed"],
          },
          {
            text: "No human trials were found in this sample search. These results do not show that the product works in people.",
            sourceIds: ["sample:pubmed"],
          },
          {
            text: "Study quality has not been appraised. These sample results cannot establish whether the product is effective or safe.",
            sourceIds: ["sample:pubmed"],
          },
        ],
      },
    },
    processing: {
      ocr: "sample",
      mock: true,
      notice: "Sample data: the scan engines aren't connected yet.",
      issues: [],
    },
  };
}
