import { Ionicons } from "@expo/vector-icons";
import { StyleSheet, Text, View } from "react-native";
import { clinicalTakeaways } from "../lib/clinicalTakeaways";
import type { CheckFinding, ClinicalSummary } from "../lib/types";
import { colors, radius, typography } from "../theme";

export function KeyTakeaways({
  finding,
  summary,
  sample = false,
}: {
  finding?: CheckFinding;
  summary?: ClinicalSummary;
  sample?: boolean;
}) {
  const takeaways = clinicalTakeaways(finding, summary);
  return (
    <View style={styles.card} testID="key-takeaways">
      <Text style={styles.heading} accessibilityRole="header">
        Key Takeaways
      </Text>
      <Text style={styles.note}>
        {takeaways.origin === "ai"
          ? sample
            ? "Sample AI summary · Demonstration data only."
            : "AI summary · Check the original sources for context."
          : "From the available records · AI summary unavailable."}
      </Text>
      {takeaways.points.map((point, index) => (
        <View key={index} style={styles.row} testID={`takeaway-${index + 1}`}>
          <View style={styles.icon} accessible={false}>
            <Ionicons name="information" size={28} color={colors.text} />
          </View>
          <View style={styles.copy}>
            <Text style={styles.body}>{point.text}</Text>
            {point.sourceIds.length > 0 && (
              <Text style={styles.citation}>
                Sources: {point.sourceIds.join(", ")}
              </Text>
            )}
          </View>
        </View>
      ))}
    </View>
  );
}
const styles = StyleSheet.create({
  card: {
    alignSelf: "stretch",
    gap: 24,
    backgroundColor: colors.pearl,
    padding: 24,
    borderRadius: radius.card,
  },
  heading: {
    color: colors.text,
    fontFamily: typography.family,
    fontSize: 26,
    fontWeight: "800",
    lineHeight: 34,
  },
  note: {
    color: colors.muted,
    fontFamily: typography.family,
    fontSize: 18,
    lineHeight: 29,
  },
  row: { flexDirection: "row", gap: 16, alignItems: "flex-start" },
  icon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.mint,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: colors.border,
  },
  copy: { flex: 1, minWidth: 0, gap: 12 },
  body: {
    color: colors.text,
    fontFamily: typography.family,
    fontSize: 20,
    lineHeight: 32,
  },
  citation: {
    color: colors.muted,
    fontFamily: typography.family,
    fontSize: 18,
    lineHeight: 29,
  },
});
