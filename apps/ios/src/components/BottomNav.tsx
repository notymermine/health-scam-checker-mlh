import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { colors, typography } from "../theme";
export function BottomNav({ active }: { active: "scan" | "library" }) {
  const router = useRouter();
  return (
    <View style={styles.nav}>
      {(
        [
          { id: "scan", title: "Scan", icon: "scan-outline", path: "/" },
          {
            id: "library",
            title: "Library",
            icon: "albums-outline",
            path: "/library",
          },
        ] as const
      ).map((tab) => (
        <Pressable
          key={tab.id}
          accessibilityRole="tab"
          accessibilityLabel={tab.title}
          accessibilityState={{ selected: active === tab.id }}
          onPress={() => router.navigate(tab.path)}
          style={[styles.tab, active === tab.id && styles.selected]}
        >
          <Ionicons
            name={tab.icon}
            size={28}
            color={active === tab.id ? colors.surface : colors.blue}
          />
          <Text
            style={[
              styles.label,
              active === tab.id && { color: colors.surface, fontWeight: "700" },
            ]}
          >
            {tab.title}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}
const styles = StyleSheet.create({
  nav: {
    flexDirection: "row",
    backgroundColor: colors.surface,
    borderTopColor: colors.border,
    borderTopWidth: 1,
    paddingVertical: 12,
    justifyContent: "center",
    gap: 16,
  },
  tab: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
    width: "40%",
    maxWidth: 240,
    minHeight: 62,
    borderRadius: 31,
    backgroundColor: colors.blueTint,
  },
  selected: { backgroundColor: colors.blue },
  label: {
    fontFamily: typography.family,
    fontSize: 18,
    color: colors.blue,
    fontWeight: "700",
  },
});
