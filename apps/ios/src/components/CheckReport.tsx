import { Text, View } from "react-native";
import type { CardModel } from "../lib/present";
import type { ClinicalSummary } from "../lib/types";
import { EvidenceSource } from "./EvidenceSource";
import { KeyTakeaways } from "./KeyTakeaways";
import { reportStyles as styles } from "./reportStyles";
import { Chip } from "./ui";

/** One reading layout shared by the full report and each check's detail screen. */
export function CheckReport({
  card,
  clinicalSummary,
  sample = false,
  onOpenLink,
}: {
  card: CardModel;
  clinicalSummary?: ClinicalSummary;
  sample?: boolean;
  onOpenLink: (url: string) => void;
}) {
  const finding = card.finding;
  return (
    <View style={styles.group}>
      <View style={styles.card}>
        <Text style={styles.heading} accessibilityRole="header">
          {card.name}
        </Text>
        <View style={styles.chips}>
          <Chip badge={card.status} />
          {card.qualifier && <Chip badge={card.qualifier} />}
        </View>
        <Text style={styles.body}>{card.title}</Text>
        {card.id !== "clinical" && (
          <>
            {!!card.subtitle && (
              <Text style={styles.body}>{card.subtitle}</Text>
            )}
            {!!card.description && (
              <Text style={styles.body}>{card.description}</Text>
            )}
          </>
        )}
      </View>
      {card.id === "clinical" && (
        <KeyTakeaways
          finding={finding}
          summary={clinicalSummary}
          sample={sample}
        />
      )}
      <Text style={styles.section} accessibilityRole="header">
        Sources
      </Text>
      {finding?.evidence.length ? (
        finding.evidence.map((ref, index) => (
          <EvidenceSource
            key={`${ref.sourceId}-${index}`}
            reference={ref}
            clinical={card.id === "clinical"}
            onOpenLink={onOpenLink}
          />
        ))
      ) : (
        <Text style={styles.body}>
          No sources were returned for this check.
        </Text>
      )}
      <View style={styles.card}>
        <Text style={styles.section} accessibilityRole="header">
          What to keep in mind
        </Text>
        {finding?.limitations.length ? (
          finding.limitations.map((text, index) => (
            <Text key={index} style={styles.body}>
              • {text}
            </Text>
          ))
        ) : (
          <Text style={styles.body}>
            {finding
              ? "No limitations reported by the check."
              : "This check has not run."}
          </Text>
        )}
      </View>
    </View>
  );
}
