import { Ionicons } from "@expo/vector-icons";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { reviewSections } from "../lib/review";
import type { VeriHealthScan } from "../lib/types";
import { colors, radius, typography } from "../theme";
import { reportStyles as s } from "./reportStyles";

/**
 * The final review, in reading order: what the product is, what to notice, what each check means,
 * and questions to take to a pharmacist or doctor. Every alert links to its FDA or NIH source.
 */
export function ReviewSummary({ scan, onOpenLink }: { scan: VeriHealthScan; onOpenLink: (url: string) => void }) {
  const r = reviewSections(scan);
  if (!r) return null;
  return (
    <View style={s.card} testID="review-summary">
      <Text style={s.heading} accessibilityRole="header">In plain words</Text>
      <Text style={styles.lead}>{r.headline}</Text>
      <Text style={s.body}>{r.context}</Text>

      {r.alerts.length > 0 && (
        <View style={styles.group}>
          <Text style={s.section} accessibilityRole="header">Worth your attention</Text>
          {r.alerts.map((a, i) => (
            <View key={i} style={styles.alert} testID={`review-alert-${i + 1}`}>
              <Ionicons name="alert-circle" size={26} color={colors.dangerText} accessible={false} />
              <View style={styles.copy}>
                <Text style={styles.alertText}>{a.text}</Text>
                {a.links.map((link) => (
                  <Pressable key={link.url} accessibilityRole="link" accessibilityLabel={`Read ${link.label}`} onPress={() => onOpenLink(link.url)} style={styles.link}>
                    <Text style={styles.linkText}>{link.label}</Text>
                    <Ionicons name="open-outline" size={20} color={colors.text} accessible={false} />
                  </Pressable>
                ))}
              </View>
            </View>
          ))}
        </View>
      )}

      <View style={styles.group}>
        <Text style={s.section} accessibilityRole="header">Key points</Text>
        {r.keyPoints.map((p, i) => (
          <Text key={i} style={s.body} testID={`review-point-${i + 1}`}>• {p}</Text>
        ))}
      </View>

      <View style={styles.group}>
        <Text style={s.section} accessibilityRole="header">How to read each check</Text>
        {r.checks.map((c) => (
          <View key={c.name} style={styles.check}>
            <Text style={styles.checkName}>{c.name}</Text>
            <Text style={s.body}>{c.meaning}</Text>
            {c.problem && <Text style={styles.problem}>Reviewer's note: {c.problem}</Text>}
          </View>
        ))}
      </View>

      <View style={styles.group}>
        <Text style={s.section} accessibilityRole="header">Questions to ask a pharmacist or doctor</Text>
        {r.questions.map((q, i) => <Text key={i} style={s.body}>• {q}</Text>)}
      </View>

      {r.adjustments.length > 0 && (
        <View style={styles.group}>
          <Text style={s.section} accessibilityRole="header">What the final review changed</Text>
          {r.adjustments.map((a, i) => <Text key={i} style={s.body}>• {a}</Text>)}
        </View>
      )}
      <Text style={s.meta}>{r.origin}</Text>
    </View>
  );
}

/** The alerts only, for the dashboard: short enough to sit under the product line. */
export function ReviewAlerts({ scan }: { scan: VeriHealthScan }) {
  const r = reviewSections(scan);
  if (!r?.alerts.length) return null;
  return (
    <View style={styles.banner} testID="review-alerts">
      {r.alerts.map((a, i) => (
        <View key={i} style={styles.bannerRow}>
          <Ionicons name="alert-circle" size={24} color={colors.dangerText} accessible={false} />
          <Text style={styles.bannerText}>{a.text}</Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  lead: { color: colors.text, fontFamily: typography.family, fontSize: 22, lineHeight: 33, fontWeight: "800" },
  group: { alignSelf: "stretch", gap: 12 },
  copy: { flex: 1, minWidth: 0, gap: 10 },
  alert: { flexDirection: "row", gap: 12, alignItems: "flex-start", backgroundColor: colors.dangerTint, borderRadius: radius.chip, padding: 18 },
  alertText: { color: colors.dangerText, fontFamily: typography.family, fontSize: 19, lineHeight: 30, fontWeight: "700" },
  link: { alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: 8, minHeight: 44, paddingHorizontal: 16, borderRadius: 22, backgroundColor: colors.surface },
  linkText: { color: colors.text, fontFamily: typography.family, fontSize: 17, fontWeight: "800" },
  check: { alignSelf: "stretch", gap: 6, paddingLeft: 16, borderLeftWidth: 3, borderLeftColor: colors.border },
  checkName: { color: colors.text, fontFamily: typography.family, fontSize: 19, lineHeight: 28, fontWeight: "800" },
  problem: { color: colors.warningText, fontFamily: typography.family, fontSize: 18, lineHeight: 28, fontWeight: "700" },
  banner: { alignSelf: "stretch", gap: 10, backgroundColor: colors.dangerTint, borderRadius: radius.chip, padding: 16 },
  bannerRow: { flexDirection: "row", gap: 10, alignItems: "flex-start" },
  bannerText: { flex: 1, color: colors.dangerText, fontFamily: typography.family, fontSize: 18, lineHeight: 28, fontWeight: "700" },
});
