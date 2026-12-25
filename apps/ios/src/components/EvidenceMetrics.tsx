import { Ionicons } from "@expo/vector-icons";
import { StyleSheet, Text, View } from "react-native";
import type { VeriHealthScan } from "../lib/types";
import { colors, radius, typography, elevation } from "../theme";
export function EvidenceMetrics({ scan }: { scan: VeriHealthScan }) {
  const count = scan.complaintsCheck?.evidence.length;
  const studies = scan.clinicalSummary?.studiesFound;
  const human = scan.clinicalSummary?.humanTrials;
  // Bars compare retrieved study counts; they never imply a quality score.
  const denominator = Math.max(studies ?? 0, human ?? 0, 1);
  return (
    <View style={s.grid}>
      <View style={s.card}>
        <View style={s.titleRow}>
          <Ionicons
            name="shield-checkmark-outline"
            size={20}
            color={colors.accent}
          />
          <Text style={s.title}>Regulatory Review Count</Text>
        </View>
        <View style={s.record}>
          <Text style={s.number}>{count ?? "—"}</Text>
          <Text style={s.unit}>
            {count === undefined
              ? "Records not checked"
              : "FDA records retrieved"}
          </Text>
        </View>
        <Text style={s.note}>
          FTC complaint totals are not publicly available. No records found does
          not establish safety.
        </Text>
      </View>
      <View style={s.card}>
        <View style={s.titleRow}>
          <Ionicons name="flask-outline" size={20} color={colors.accent} />
          <Text style={s.title}>Science Quality</Text>
        </View>
        {[
          {
            label: "Scientific backing",
            value: studies,
            detail: "studies found",
          },
          { label: "Clinical evidence", value: human, detail: "human trials" },
        ].map((row) => (
          <View key={row.label} style={s.metric}>
            <View style={s.labels}>
              <Text style={s.label}>{row.label}</Text>
              <Text style={s.value}>
                {row.value === undefined
                  ? "Not assessed"
                  : `${row.value} ${row.detail}`}
              </Text>
            </View>
            <View style={s.track}>
              <View
                style={[
                  s.bar,
                  { width: `${((row.value ?? 0) / denominator) * 100}%` },
                ]}
              />
            </View>
          </View>
        ))}
        <Text style={s.note}>
          {scan.clinicalSummary?.appraised
            ? "Methodology appraisal available in the full report."
            : "Study counts show retrieval, not strength. Methodology appraisal has not been completed."}
        </Text>
      </View>
    </View>
  );
}
const s = StyleSheet.create({
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 16 },
  card: {
    ...elevation,
    flexGrow: 1,
    flexBasis: 260,
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 28,
    gap: 16,
  },
  titleRow: { flexDirection: "row", gap: 8, alignItems: "center" },
  title: {
    flex: 1,
    color: colors.text,
    fontFamily: typography.family,
    fontSize: 18,
    fontWeight: "700",
  },
  record: { flexDirection: "row", alignItems: "center", gap: 12 },
  number: {
    fontFamily: typography.family,
    fontSize: 56,
    fontWeight: "700",
    color: colors.blue,
  },
  unit: {
    color: colors.muted,
    fontFamily: typography.family,
    fontSize: 18,
    flex: 1,
  },
  note: {
    color: colors.muted,
    fontFamily: typography.family,
    fontSize: 18,
    lineHeight: 28,
  },
  metric: { gap: 8 },
  labels: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    gap: 5,
  },
  label: {
    color: colors.text,
    fontFamily: typography.family,
    fontSize: 18,
    fontWeight: "600",
  },
  value: { color: colors.muted, fontFamily: typography.family, fontSize: 18 },
  track: {
    height: 12,
    backgroundColor: colors.surfaceRaised,
    borderRadius: 5,
    overflow: "hidden",
  },
  bar: { height: 12, backgroundColor: colors.accent, borderRadius: 5 },
});
