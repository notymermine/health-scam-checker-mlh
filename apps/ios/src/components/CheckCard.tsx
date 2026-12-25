import { Ionicons } from "@expo/vector-icons";
import { useState } from "react";
import { Animated, Pressable, StyleSheet, Text, View } from "react-native";
import type { CardModel } from "../lib/present";
import { colors, radius, elevation, typography } from "../theme";
import { useReducedMotion } from "./Motion";
import { Chip } from "./ui";

const MODULES = {
  fda: {
    color: colors.blue,
    label: "REGULATORY STATUS",
    caption: "Product classification",
  },
  complaints: {
    color: colors.blue,
    label: "MANUFACTURER RECORD",
    caption: "Public enforcement records",
  },
  clinical: {
    color: colors.accent,
    label: "CLINICAL RESEARCH",
    caption: "PubMed · study methodology",
  },
};

export function CheckCard({
  card,
  onPress,
}: {
  card: CardModel;
  onPress: () => void;
}) {
  const module = MODULES[card.id];
  const reduced = useReducedMotion();
  const [scale] = useState(() => new Animated.Value(1));
  const press = (toValue: number) =>
    reduced
      ? scale.setValue(1)
      : Animated.spring(scale, {
          toValue,
          useNativeDriver: true,
          speed: 28,
          bounciness: 0,
        }).start();
  return (
    <Animated.View style={[styles.floating, { transform: [{ scale }] }]}>
      <Pressable
        onPress={onPress}
        onPressIn={() => press(0.985)}
        onPressOut={() => press(1)}
        accessibilityRole="button"
        accessibilityLabel={`${card.name}: ${card.status.label}. ${card.title}. ${card.description}`}
        accessibilityHint="Opens the sources and limitations for this check"
        testID={`card-${card.id}`}
        style={styles.card}
      >
        <View
          pointerEvents="none"
          style={[styles.orb, { backgroundColor: module.color }]}
        />
        <Text style={styles.eyebrow}>{module.label}</Text>
        <View style={styles.headingRow}>
          <Text style={styles.heading}>{card.name}</Text>
          <View style={[styles.icon, { borderColor: module.color }]}>
            <Ionicons name={card.icon} size={25} color={module.color} />
          </View>
        </View>
        <View style={styles.chips}>
          <Chip badge={card.status} />
          {card.qualifier && <Chip badge={card.qualifier} />}
        </View>
        <Text style={styles.title}>{card.title}</Text>
        <View style={styles.bottom}>
          <Text style={styles.caption}>View sources & details</Text>
          <Ionicons name="arrow-forward" size={19} color={module.color} />
        </View>
      </Pressable>
    </Animated.View>
  );
}
const styles = StyleSheet.create({
  floating: {
    ...elevation,
    backgroundColor: colors.surface,
    borderRadius: radius.card,
  },
  card: {
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 28,
    gap: 18,
    overflow: "hidden",
    backgroundColor: colors.surface,
  },
  orb: {
    position: "absolute",
    width: 140,
    height: 140,
    borderRadius: 50,
    right: -65,
    top: -65,
    opacity: 0.12,
    transform: [{ rotate: "25deg" }],
  },
  eyebrow: {
    color: colors.text,
    fontFamily: typography.family,
    fontSize: 18,
    letterSpacing: 1.7,
    fontWeight: "800",
  },
  headingRow: { flexDirection: "row", alignItems: "center", gap: 16 },
  heading: {
    flex: 1,
    color: colors.text,
    fontFamily: typography.family,
    fontSize: 24,
    lineHeight: 31,
    fontWeight: "700",
    letterSpacing: -0.5,
  },
  icon: {
    width: 52,
    height: 52,
    borderRadius: 18,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.background,
  },
  chips: { flexDirection: "row", gap: 6, flexWrap: "wrap" },
  title: {
    color: colors.text,
    fontFamily: typography.family,
    fontSize: 18,
    lineHeight: 28,
    fontWeight: "600",
  },
  subtitle: {
    color: colors.accent,
    fontFamily: typography.family,
    fontSize: 18,
    lineHeight: 28,
  },
  description: {
    color: colors.muted,
    fontFamily: typography.family,
    fontSize: 18,
    lineHeight: 28,
  },
  bottom: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: colors.blueTint,
    borderRadius: 24,
    paddingHorizontal: 18,
    minHeight: 58,
    borderTopWidth: 0,
    borderTopColor: colors.border,
    paddingVertical: 14,
    marginTop: 2,
  },
  source: { flexDirection: "row", gap: 7, alignItems: "center", flex: 1 },
  dot: { width: 5, height: 5, borderRadius: 3 },
  caption: {
    color: colors.text,
    fontFamily: typography.family,
    fontSize: 18,
    fontWeight: "700",
    flexShrink: 1,
  },
});
