import { StyleSheet, View } from "react-native";

/** Static ambient light adds depth without moving behind readable content. */
export function SpatialBackground() {
  return (
    <View
      pointerEvents="none"
      accessible={false}
      style={[StyleSheet.absoluteFill, { overflow: "hidden" }]}
    >
      <View style={[styles.orb, styles.mint]} />
      <View style={[styles.orb, styles.aqua]} />
    </View>
  );
}
const styles = StyleSheet.create({
  orb: { position: "absolute", width: 680, height: 680, borderRadius: 340 },
  mint: {
    top: -160,
    right: -300,
    backgroundImage:
      "radial-gradient(circle, rgba(144,238,206,0.38) 0%, rgba(180,248,226,0.16) 40%, rgba(247,251,251,0) 70%)",
  },
  aqua: {
    top: 400,
    left: -330,
    backgroundImage:
      "radial-gradient(circle, rgba(134,221,239,0.26) 0%, rgba(190,241,247,0.12) 42%, rgba(247,251,251,0) 70%)",
  },
});
