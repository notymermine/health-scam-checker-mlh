import { Ionicons } from "@expo/vector-icons";
import { useId, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import type { EvidenceReference } from "../lib/types";
import { colors, elevation, radius, typography } from "../theme";

export function EvidenceSource({
  reference,
  clinical = false,
  onOpenLink,
}: {
  reference: EvidenceReference;
  clinical?: boolean;
  onOpenLink: (url: string) => void;
}) {
  const [focus, setFocus] = useState<"accordion" | "link" | null>(null);
  const [expanded, setExpanded] = useState(false);
  const panelId = `original-${useId().replace(/:/g, "")}`;
  const retrieved = new Date(reference.retrievedAt);
  const title = clinical ? "Original Clinical Text" : "Original Source Text";
  return (
    <View style={styles.card} testID="evidence-source">
      <Text style={styles.heading} accessibilityRole="header">
        {reference.sourceId}
      </Text>
      {Number.isFinite(retrieved.getTime()) && (
        <Text style={styles.meta}>
          Retrieved{" "}
          {retrieved.toLocaleDateString(undefined, {
            year: "numeric",
            month: "short",
            day: "numeric",
          })}
        </Text>
      )}
      {reference.excerpt ? (
        <>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${expanded ? "Hide" : "View"} ${title}`}
            accessibilityHint={`Shows the text returned for ${reference.sourceId}`}
            accessibilityState={{ expanded }}
            aria-expanded={expanded}
            aria-controls={panelId}
            onPress={() => setExpanded((value) => !value)}
            onFocus={() => setFocus("accordion")}
            onBlur={() => setFocus(null)}
            style={({ pressed }) => [
              styles.accordion,
              pressed && styles.pressed,
              focus === "accordion" && styles.focused,
            ]}
          >
            <Text style={styles.accordionLabel}>
              {expanded ? "Hide" : "View"} {title}
            </Text>
            <Ionicons
              name={expanded ? "chevron-up" : "chevron-down"}
              size={32}
              color={colors.text}
              accessible={false}
            />
          </Pressable>
          <View
            nativeID={panelId}
            accessibilityElementsHidden={!expanded}
            importantForAccessibility={
              expanded ? "auto" : "no-hide-descendants"
            }
            style={[styles.original, !expanded && { display: "none" }]}
          >
            <Text style={styles.body}>{reference.excerpt}</Text>
          </View>
        </>
      ) : (
        <Text style={styles.body}>
          No original text was returned for this record.
        </Text>
      )}
      {reference.sourceUrl && /^https?:\/\//i.test(reference.sourceUrl) && (
        <Pressable
          accessibilityRole="link"
          accessibilityLabel={`Read source ${reference.sourceId}`}
          onPress={() => onOpenLink(reference.sourceUrl!)}
          onFocus={() => setFocus("link")}
          onBlur={() => setFocus(null)}
          style={({ pressed }) => [
            styles.link,
            pressed && styles.pressed,
            focus === "link" && styles.focused,
          ]}
        >
          <Text style={styles.linkText}>Open source website</Text>
          <Ionicons
            name="open-outline"
            size={24}
            color={colors.text}
            accessible={false}
          />
        </Pressable>
      )}
    </View>
  );
}
const styles = StyleSheet.create({
  card: {
    ...elevation,
    alignSelf: "stretch",
    gap: 24,
    padding: 28,
    borderRadius: radius.card,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  heading: {
    color: colors.text,
    fontFamily: typography.family,
    fontSize: 22,
    lineHeight: 32,
    fontWeight: "800",
  },
  meta: {
    color: colors.muted,
    fontFamily: typography.family,
    fontSize: 18,
    lineHeight: 29,
  },
  accordion: {
    ...elevation,
    minHeight: 72,
    backgroundColor: colors.pearl,
    borderWidth: 1,
    borderTopColor: colors.surface,
    borderColor: colors.border,
    borderBottomWidth: 3,
    borderRadius: 36,
    paddingHorizontal: 22,
    paddingVertical: 18,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 16,
  },
  accordionLabel: {
    flex: 1,
    color: colors.text,
    fontFamily: typography.family,
    fontSize: 20,
    lineHeight: 30,
    fontWeight: "800",
  },
  pressed: { transform: [{ translateY: 2 }], shadowOpacity: 0.03 },
  focused: { outlineColor: colors.text, outlineWidth: 3, outlineOffset: 4 },
  original: {
    borderLeftWidth: 3,
    borderLeftColor: colors.border,
    paddingLeft: 20,
    paddingVertical: 8,
  },
  body: {
    color: colors.text,
    fontFamily: typography.family,
    fontSize: 18,
    lineHeight: 30,
  },
  link: {
    minHeight: 64,
    alignSelf: "stretch",
    borderRadius: 32,
    paddingHorizontal: 22,
    paddingVertical: 16,
    backgroundColor: colors.blueTint,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 16,
  },
  linkText: {
    flex: 1,
    color: colors.text,
    fontFamily: typography.family,
    fontSize: 18,
    lineHeight: 28,
    fontWeight: "800",
  },
});
