import { Ionicons } from "@expo/vector-icons";
import type { ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import type { Badge } from "../lib/present";
import { colors, radius, elevation, toneColors, typography } from "../theme";

export function Logo({ size = 20 }: { size?: number }) {
  return (
    <View
      style={styles.logo}
      accessibilityRole="header"
      accessibilityLabel="VeriHealth"
    >
      <Ionicons name="checkmark-done" size={size + 2} color={colors.accent} />
      <Text style={[styles.logoText, { fontSize: size }]}>
        Veri<Text style={{ color: colors.accent }}>Health</Text>
      </Text>
    </View>
  );
}

export function AppHeader({ onBack }: { onBack?: () => void }) {
  return (
    <View style={styles.header}>
      <View style={styles.headerSide}>
        {onBack && (
          <Pressable
            onPress={onBack}
            hitSlop={12}
            style={styles.backButton}
            accessibilityRole="button"
            accessibilityLabel="Back"
          >
            <Ionicons name="chevron-back" size={32} color={colors.text} />
          </Pressable>
        )}
      </View>
      <Logo />
      <View style={[styles.headerSide, styles.headerRight]}>
        <View
          style={styles.avatar}
          testID="profile-indicator"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          <Ionicons name="person" size={24} color={colors.muted} />
        </View>
      </View>
    </View>
  );
}

export function Chip({ badge }: { badge: Badge }) {
  const tone = toneColors[badge.tone];
  return (
    <View
      style={[
        styles.chip,
        { backgroundColor: tone.tint, borderColor: tone.border },
      ]}
    >
      <Ionicons name={badge.icon} size={18} color={tone.text} />
      <Text style={[styles.chipText, { color: tone.text }]}>{badge.label}</Text>
    </View>
  );
}

export function SampleBanner({
  text,
  tone = "warning",
}: {
  text: string;
  tone?: "warning" | "info";
}) {
  const info = tone === "info";
  return (
    <View
      style={[styles.sample, info && styles.info]}
      accessibilityRole={info ? "text" : "alert"}
    >
      <Ionicons
        name="information-circle"
        size={16}
        color={info ? colors.accent : colors.warningText}
      />
      <Text style={[styles.sampleText, info && { color: colors.muted }]}>
        {text}
      </Text>
    </View>
  );
}

export function Button({
  label,
  icon,
  onPress,
  variant = "primary",
  disabled,
}: {
  label: string;
  icon?: keyof typeof Ionicons.glyphMap;
  onPress: () => void;
  variant?: "primary" | "secondary";
  disabled?: boolean;
}) {
  const primary = variant === "primary";
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [
        styles.button,
        primary ? styles.buttonPrimary : styles.buttonSecondary,
        pressed && { transform: [{ translateY: 2 }], shadowOpacity: 0.02 },
        disabled && { opacity: 0.7 },
      ]}
    >
      {icon && (
        <Ionicons
          name={icon}
          size={26}
          color={primary ? colors.accentText : colors.text}
        />
      )}
      <Text
        style={[
          styles.buttonText,
          { color: primary ? colors.accentText : colors.text },
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

export function Card({
  children,
  borderColor = colors.border,
}: {
  children: ReactNode;
  borderColor?: string;
}) {
  return <View style={[styles.card, { borderColor }]}>{children}</View>;
}

const styles = StyleSheet.create({
  logo: { flexDirection: "row", alignItems: "center", gap: 4 },
  logoText: {
    fontFamily: typography.family,
    color: colors.text,
    fontWeight: "800",
    letterSpacing: 0.2,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    height: 68,
    flexShrink: 0,
    zIndex: 10,
    backgroundColor: colors.background,
  },
  backButton: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  headerSide: { width: 52 },
  headerRight: { alignItems: "flex-end" },
  avatar: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: colors.surfaceRaised,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: "center",
    justifyContent: "center",
  },
  chip: {
    boxShadow:
      "inset 0 2px 4px rgba(20,63,76,0.18), inset 0 -2px 2px rgba(255,255,255,0.95), 0 2px 4px rgba(20,63,76,0.08)",
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: radius.chip,
    borderWidth: 1,
  },
  chipText: { fontFamily: typography.family, fontSize: 18, fontWeight: "700" },
  sample: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: colors.warningTint,
    borderWidth: 1,
    borderColor: colors.warning,
  },
  sampleText: {
    color: colors.warningText,
    fontFamily: typography.family,
    fontSize: 18,
    lineHeight: 28,
    fontWeight: "600",
    flexShrink: 1,
  },
  info: { backgroundColor: colors.mint, borderColor: colors.border },
  button: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    minHeight: 68,
    borderRadius: 34,
    paddingHorizontal: 22,
    paddingVertical: 16,
  },
  buttonPrimary: {
    ...elevation,
    backgroundColor: colors.tealBright,
    borderBottomWidth: 4,
    borderBottomColor: "#29B99D",
  },
  buttonSecondary: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderBottomWidth: 3,
    borderColor: colors.border,
    ...elevation,
  },
  buttonText: {
    fontFamily: typography.family,
    fontSize: 20,
    fontWeight: "800",
    flexShrink: 1,
    textAlign: "center",
  },
  card: {
    ...elevation,
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    borderWidth: 1.5,
    padding: 14,
  },
});
