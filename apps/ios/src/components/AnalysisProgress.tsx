import { Ionicons } from "@expo/vector-icons";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { colors, radius, typography } from "../theme";
import { IndeterminateProgress, Reveal } from "./Motion";
import { Button } from "./ui";
export function AnalysisProgress({
  sample,
  onCancel,
}: {
  sample: boolean;
  onCancel: () => void;
}) {
  return (
    <View style={s.wrap} accessibilityLiveRegion="polite">
      <View style={s.panel}>
        <View style={s.wheel}>
          <ActivityIndicator color={colors.accent} size="large" />
        </View>
        <Text style={s.kicker}>A CLOSER LOOK, IN PROGRESS</Text>
        <Text style={s.heading}>VeriHealth Analysis</Text>
        <Text style={s.body}>
          {sample
            ? "Preparing a clearly labeled sample report."
            : "Reading your image and gathering the evidence available for this scan."}
        </Text>
        <IndeterminateProgress />
      </View>
      <View style={s.steps}>
        {[
          {
            icon: "scan-outline",
            title: "Read the label or claim",
            note: "Identify the product and its exact wording",
          },
          {
            icon: "search-outline",
            title: "Look for supporting evidence",
            note: "PubMed · FDA · FTC public resources",
          },
          {
            icon: "document-text-outline",
            title: "Bring it all together",
            note: "Findings, sources and what’s still unknown",
          },
        ].map((step, i) => (
          <Reveal key={step.title} delay={i * 160}>
            <View style={s.step}>
              <View style={s.stepIcon}>
                <Ionicons
                  name={step.icon as "scan-outline"}
                  color={colors.accent}
                  size={20}
                />
              </View>
              <View style={{ flex: 1, gap: 4 }}>
                <Text style={s.stepTitle}>{step.title}</Text>
                <Text style={s.stepNote}>{step.note}</Text>
              </View>
            </View>
          </Reveal>
        ))}
      </View>
      <Text style={s.disclosure}>
        Checks depend on connected services. The report will show which sources
        were actually checked. This can take up to 30 seconds.
      </Text>
      <Button label="Cancel analysis" variant="secondary" onPress={onCancel} />
    </View>
  );
}
const s = StyleSheet.create({
  wrap: { gap: 18 },
  panel: {
    backgroundColor: colors.mint,
    borderRadius: radius.card,
    padding: 22,
    gap: 10,
    alignItems: "center",
  },
  wheel: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: colors.surface,
    justifyContent: "center",
    alignItems: "center",
    marginBottom: 4,
  },
  kicker: {
    color: colors.accent,
    fontFamily: typography.family,
    fontSize: 14,
    letterSpacing: 1.7,
    fontWeight: "700",
  },
  heading: {
    fontFamily: typography.family,
    fontSize: 25,
    fontWeight: "700",
    color: colors.text,
  },
  body: {
    color: colors.muted,
    fontFamily: typography.family,
    fontSize: 18,
    lineHeight: 25,
    textAlign: "center",
  },
  steps: { gap: 16 },
  step: { flexDirection: "row", alignItems: "center", gap: 12 },
  stepIcon: {
    width: 40,
    height: 40,
    borderRadius: 14,
    backgroundColor: colors.surfaceRaised,
    justifyContent: "center",
    alignItems: "center",
  },
  stepTitle: {
    fontFamily: typography.family,
    fontSize: 18,
    fontWeight: "600",
    color: colors.text,
  },
  stepNote: {
    fontFamily: typography.family,
    fontSize: 16,
    color: colors.muted,
  },
  disclosure: {
    fontFamily: typography.family,
    fontSize: 15,
    lineHeight: 24,
    color: colors.muted,
  },
});
