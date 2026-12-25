import { SpatialBackground } from "../components/SpatialBackground";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { BottomNav } from "../components/BottomNav";
import { AppHeader, Button, SampleBanner } from "../components/ui";
import type { VeriHealthScan } from "../lib/types";
import { productLabel } from "../lib/present";
import { useLibrary } from "../state/LibraryContext";
import { useScan } from "../state/ScanContext";
import { colors, radius, typography, elevation } from "../theme";
const groups = [
  { id: "all", label: "All reports", icon: "albums" },
  { id: "verified", label: "Fully verified", icon: "shield-checkmark" },
  { id: "review", label: "Take a closer look", icon: "search" },
  { id: "sample", label: "Sample reports", icon: "document-text" },
] as const;
type Group = (typeof groups)[number]["id"];
function inGroup(report: VeriHealthScan, group: Group) {
  if (group === "all") return true;
  if (group === "sample") return report.processing.mock;
  if (report.processing.mock) return false;
  const verified = [
    report.regulatoryCheck,
    report.complaintsCheck,
    report.clinicalEvidenceCheck,
  ].every((f) => f?.status === "verified");
  return group === "verified" ? verified : !verified;
}
export default function Library() {
  const library = useLibrary();
  const { openReport } = useScan();
  const router = useRouter();
  const [group, setGroup] = useState<Group>("all");
  const [query, setQuery] = useState("");
  const reports = library.reports
    .filter((r) => inGroup(r, group))
    .filter((r) =>
      `${productLabel(r).name ?? ""} ${r.capturedClaims.map((c) => c.text).join(" ")}`
        .toLowerCase()
        .includes(query.toLowerCase()),
    );
  return (
    <SafeAreaView style={s.screen} edges={["top", "bottom"]}>
      <SpatialBackground />
      <AppHeader />
      <ScrollView contentContainerStyle={s.content}>
        <Text style={s.kicker}>YOUR KNOWLEDGE, ALL TOGETHER</Text>
        <Text style={s.title}>Your Library</Text>
        <Text style={s.note}>
          Fully verified reports are saved automatically. Save other reports
          from your results.
        </Text>
        <View style={s.grid}>
          {groups.map((item) => (
            <Pressable
              key={item.id}
              accessibilityRole="button"
              accessibilityLabel={item.label}
              accessibilityState={{ selected: group === item.id }}
              onPress={() => setGroup(item.id)}
              style={[s.gridTile, group === item.id && s.gridSelected]}
            >
              <View style={s.tileHead}>
                <Ionicons name={item.icon} size={36} color={colors.surface} />
                <Text style={s.tileCount}>
                  {library.reports.filter((r) => inGroup(r, item.id)).length}
                </Text>
              </View>
              <Text style={s.tileLabel}>{item.label}</Text>
              {group === item.id && (
                <Ionicons
                  name="checkmark-circle"
                  size={24}
                  color={colors.surface}
                />
              )}
            </Pressable>
          ))}
        </View>
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search products and claims"
          placeholderTextColor={colors.faint}
          accessibilityLabel="Search saved reports"
          style={s.search}
        />
        <Text style={s.privacy}>
          Saved on this device · Reports only, never your uploaded images.
        </Text>
        {library.error && <SampleBanner text={library.error} />}
        {!library.ready ? (
          <ActivityIndicator color={colors.accent} />
        ) : reports.length ? (
          reports.map((report) => (
            <View key={report.scanId} style={s.card}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Open ${productLabel(report).name ?? "saved report"}`}
                onPress={() => {
                  openReport(report);
                  router.push("/scan");
                }}
                style={s.report}
              >
                <View style={s.icon}>
                  <Ionicons
                    name="document-text-outline"
                    size={24}
                    color={colors.accent}
                  />
                </View>
                <View style={{ flex: 1, gap: 5 }}>
                  <Text style={s.name}>
                    {productLabel(report).name ?? "Health claim report"}
                  </Text>
                  <Text style={s.note}>
                    {new Date(report.createdAt).toLocaleDateString()}
                    {report.processing.mock ? " · Sample data" : ""}
                  </Text>
                  <Text numberOfLines={2} style={s.note}>
                    {report.capturedClaims[0]?.text ?? "No claim identified"}
                  </Text>
                </View>
                <Ionicons
                  name="chevron-forward"
                  size={18}
                  color={colors.accent}
                />
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Remove ${productLabel(report).name ?? "report"} from Library`}
                onPress={() => void library.remove(report.scanId)}
                style={s.remove}
              >
                <Text style={s.removeText}>Remove from Library</Text>
              </Pressable>
            </View>
          ))
        ) : (
          <View style={s.empty}>
            <Ionicons name="albums-outline" color={colors.accent} size={46} />
            <Text style={s.emptyTitle}>
              {query
                ? "No matching reports"
                : group !== "all"
                  ? "No reports in this group"
                  : "Your curiosity belongs here"}
            </Text>
            <Text style={s.emptyNote}>
              {query
                ? "Try a product name or a word from the claim."
                : "Scan a product, explore the evidence, then save your report to find it here."}
            </Text>
            {!query && (
              <Button
                label="Start your first scan"
                icon="scan-outline"
                onPress={() => router.navigate("/")}
              />
            )}
          </View>
        )}
      </ScrollView>
      <BottomNav active="library" />
    </SafeAreaView>
  );
}
const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: {
    width: "100%",
    maxWidth: 800,
    alignSelf: "center",
    padding: 24,
    paddingBottom: 40,
    gap: 16,
  },
  kicker: {
    fontFamily: typography.family,
    fontSize: 14,
    color: colors.accent,
    letterSpacing: 1.7,
    fontWeight: "700",
  },
  title: {
    fontFamily: typography.family,
    fontSize: 34,
    fontWeight: "700",
    color: colors.text,
    letterSpacing: -1,
  },
  note: {
    color: colors.muted,
    fontFamily: typography.family,
    fontSize: 17,
    lineHeight: 24,
  },
  privacy: { color: colors.faint, fontFamily: typography.family, fontSize: 15 },
  search: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 16,
    minHeight: 68,
    paddingHorizontal: 16,
    fontFamily: typography.family,
    fontSize: 18,
    color: colors.text,
  },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 16 },
  gridTile: {
    ...elevation,
    flexBasis: "45%",
    flexGrow: 1,
    minHeight: 180,
    padding: 20,
    borderRadius: 28,
    gap: 16,
    backgroundColor: colors.blue,
    borderWidth: 3,
    borderColor: colors.blue,
  },
  gridSelected: { backgroundColor: "#11649E", borderColor: "#0C4D7B" },
  tileHead: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 8,
  },
  tileCount: {
    fontFamily: typography.family,
    color: colors.surface,
    fontSize: 26,
    fontWeight: "800",
  },
  tileLabel: {
    fontFamily: typography.family,
    color: colors.surface,
    fontSize: 20,
    lineHeight: 26,
    fontWeight: "800",
  },
  card: {
    ...elevation,
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    padding: 24,
    gap: 8,
    borderWidth: 1,
    borderColor: colors.border,
  },
  report: { flexDirection: "row", alignItems: "center", gap: 12 },
  name: {
    color: colors.text,
    fontWeight: "700",
    fontFamily: typography.family,
    fontSize: 18,
  },
  icon: {
    width: 48,
    height: 48,
    borderRadius: 16,
    backgroundColor: colors.mint,
    alignItems: "center",
    justifyContent: "center",
  },
  remove: {
    backgroundColor: colors.dangerTint,
    borderRadius: 28,
    paddingHorizontal: 20,
    marginTop: 16,
    minHeight: 58,
    justifyContent: "center",
    alignSelf: "flex-end",
  },
  removeText: {
    fontFamily: typography.family,
    fontSize: 17,
    color: colors.dangerText,
  },
  empty: {
    alignItems: "center",
    gap: 16,
    backgroundColor: colors.mint,
    borderRadius: radius.card,
    padding: 32,
    marginTop: 16,
  },
  emptyTitle: {
    fontFamily: typography.family,
    fontSize: 23,
    color: colors.text,
    fontWeight: "700",
    textAlign: "center",
  },
  emptyNote: {
    color: colors.muted,
    fontFamily: typography.family,
    fontSize: 18,
    lineHeight: 26,
    textAlign: "center",
    marginBottom: 10,
  },
});
