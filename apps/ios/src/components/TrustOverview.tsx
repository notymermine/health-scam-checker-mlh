import { Ionicons } from "@expo/vector-icons";
import { Image, StyleSheet, Text, View } from "react-native";
import { colors, radius, typography, elevation } from "../theme";
import type { VeriHealthScan } from "../lib/types";

export function assessment(scan: VeriHealthScan) {
  const findings = [
    scan.regulatoryCheck,
    scan.complaintsCheck,
    scan.clinicalEvidenceCheck,
  ];
  if (findings.some((f) => f?.status === "concern"))
    return {
      title: "A closer look is worthwhile",
      text: "At least one check raised a concern. Review the source records and discuss any questions with your healthcare professional.",
    };
  if (
    findings.some(
      (f) =>
        !f ||
        f.status === "insufficient_evidence" ||
        f.status === "not_verified",
    )
  )
    return {
      title: "There’s more to understand",
      text: "The available evidence doesn’t tell the whole story. Missing data is a reason to ask questions, not a verdict on safety.",
    };
  return {
    title: "Your evidence, in perspective",
    text: "Read the findings together with their sources and limitations. These checks don’t determine whether a product is right for you.",
  };
}
export function TrustOverview({ scan }: { scan: VeriHealthScan }) {
  const summary = assessment(scan);
  const completed = [
    scan.regulatoryCheck,
    scan.complaintsCheck,
    scan.clinicalEvidenceCheck,
  ].filter(Boolean).length;
  return (
    <View style={s.card}>
      <Text style={s.overline}>YOUR HEALTH, WITH A LITTLE MORE CLARITY</Text>
      <Text style={s.heading}>Trust Score</Text>
      <View style={s.visual}>
        <View style={s.heartStage}>
          <View style={s.heartGlow} />
          <Image
            source={require("../../assets/images/trust-heart.png")}
            style={s.heart}
            resizeMode="contain"
            accessible={false}
          />
        </View>
        <View style={s.scoreGroup}>
          <View style={s.rating} accessibilityLabel="Trust score unavailable">
            <Text style={s.score}>—</Text>
            <Text style={s.outOf}>/ 10</Text>
          </View>
          <Text style={s.note}>Not rated</Text>
        </View>
      </View>
      <Text style={s.sub}>
        A validated scoring method is not available yet.
      </Text>
      <View style={s.summary}>
        <Ionicons name="leaf-outline" size={21} color={colors.accent} />
        <View style={s.text}>
          <Text style={s.summaryTitle}>{summary.title}</Text>
          <Text style={s.summaryText}>{summary.text}</Text>
        </View>
      </View>
      <Text style={s.foot}>
        {completed} of 3 checks returned · Source details below
        {scan.processing.mock ? " · Sample report" : ""}
      </Text>
    </View>
  );
}
const s = StyleSheet.create({
  card: {
    ...elevation,
    borderRadius: radius.card,
    padding: 28,
    gap: 16,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: "center",
  },
  overline: {
    fontFamily: typography.family,
    color: colors.text,
    fontSize: 18,
    lineHeight: 28,
    fontWeight: "800",
    textAlign: "center",
    letterSpacing: 1,
  },
  heading: {
    fontFamily: typography.family,
    color: colors.text,
    fontSize: 32,
    lineHeight: 40,
    fontWeight: "800",
  },
  visual: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    alignItems: "center",
    gap: 16,
  },
  scoreGroup: { alignItems: "center", gap: 4 },
  heartStage: {
    height: 160,
    width: 160,
    alignItems: "center",
    justifyContent: "center",
  },
  heartGlow: {
    position: "absolute",
    width: 240,
    height: 200,
    borderRadius: 100,
    backgroundImage:
      "radial-gradient(circle, rgba(110,231,197,0.22) 0%, rgba(255,255,255,0) 70%)",
  },
  heart: { width: 160, height: 155 },
  rating: { flexDirection: "row", gap: 8, alignItems: "baseline" },
  score: {
    fontFamily: typography.family,
    color: colors.blue,
    fontSize: 64,
    lineHeight: 72,
    fontWeight: "800",
  },
  outOf: { fontFamily: typography.family, color: colors.muted, fontSize: 24 },
  text: { flex: 1, gap: 8, minWidth: 0 },
  note: {
    fontFamily: typography.family,
    color: colors.blue,
    fontSize: 21,
    fontWeight: "800",
  },
  sub: {
    fontFamily: typography.family,
    color: colors.muted,
    fontSize: 18,
    lineHeight: 28,
    textAlign: "center",
  },
  summary: {
    alignSelf: "stretch",
    backgroundColor: colors.blueTint,
    borderRadius: 24,
    padding: 24,
    flexDirection: "row",
    gap: 12,
    marginTop: 8,
  },
  summaryTitle: {
    fontFamily: typography.family,
    color: colors.text,
    fontWeight: "800",
    fontSize: 21,
    lineHeight: 28,
  },
  summaryText: {
    fontFamily: typography.family,
    color: colors.muted,
    fontSize: 18,
    lineHeight: 28,
  },
  foot: {
    fontFamily: typography.family,
    color: colors.muted,
    fontSize: 18,
    lineHeight: 28,
    textAlign: "center",
  },
});
