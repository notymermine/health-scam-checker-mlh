import { Ionicons } from "@expo/vector-icons";
import { StyleSheet, Text, View } from "react-native";
import { colors } from "../theme";

/** Code-native illustration stays crisp across phones, tablets and desktop. */
export function CaptureIllustration() {
  return (
    <View style={s.scene} accessible={false}>
      <View style={s.halo} />
      <View style={s.smallCircle} />
      <View style={s.bottle}>
        <View style={s.cap} />
        <View style={s.label}>
          <Ionicons name="leaf" size={30} color={colors.accent} />
          <Text style={s.labelText}>WELLNESS</Text>
          <View style={s.rule} />
          <View style={[s.rule, { width: 26 }]} />
        </View>
      </View>
      <View style={s.phone}>
        <View style={s.notch} />
        <View style={s.frame}>
          <Ionicons name="scan-outline" size={57} color={colors.accent} />
        </View>
        <View style={s.shutter} />
      </View>
      <View style={s.check}>
        <Ionicons name="checkmark" size={19} color={colors.accentText} />
        <Text style={s.checkText}>A little clarity goes a long way</Text>
      </View>
      <View style={s.spark}>
        <Ionicons name="sparkles" size={22} color={colors.coral} />
      </View>
    </View>
  );
}
const s = StyleSheet.create({
  scene: {
    height: 235,
    width: "100%",
    alignItems: "center",
    justifyContent: "center",
  },
  halo: {
    width: 210,
    height: 210,
    borderRadius: 105,
    backgroundColor: colors.mint,
    position: "absolute",
  },
  smallCircle: {
    width: 75,
    height: 75,
    borderRadius: 40,
    backgroundColor: "#F4DFD2",
    position: "absolute",
    left: "18%",
    top: 22,
  },
  bottle: {
    width: 92,
    height: 138,
    borderRadius: 20,
    backgroundColor: "#F2E6D4",
    borderColor: "#D7C8AE",
    borderWidth: 1,
    transform: [{ rotate: "-12deg" }],
    marginLeft: -70,
    marginTop: 7,
    alignItems: "center",
  },
  cap: {
    width: 66,
    height: 21,
    backgroundColor: colors.deepTeal,
    borderRadius: 5,
    marginTop: -14,
  },
  label: {
    backgroundColor: colors.surface,
    width: 80,
    marginTop: 18,
    padding: 10,
    alignItems: "center",
    gap: 6,
  },
  labelText: {
    fontSize: 7,
    fontWeight: "800",
    letterSpacing: 1,
    color: colors.text,
  },
  rule: {
    height: 3,
    width: 40,
    backgroundColor: colors.border,
    borderRadius: 2,
  },
  phone: {
    width: 101,
    height: 166,
    backgroundColor: colors.surface,
    borderColor: colors.deepTeal,
    borderWidth: 5,
    borderRadius: 21,
    position: "absolute",
    marginLeft: 100,
    transform: [{ rotate: "12deg" }],
    alignItems: "center",
    gap: 12,
  },
  notch: {
    width: 30,
    height: 7,
    borderRadius: 5,
    backgroundColor: colors.deepTeal,
  },
  frame: {
    width: 72,
    height: 88,
    backgroundColor: colors.surfaceRaised,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 10,
  },
  shutter: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: colors.coral,
  },
  check: {
    position: "absolute",
    bottom: 8,
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    borderRadius: 20,
    backgroundColor: colors.deepTeal,
    paddingVertical: 9,
    paddingHorizontal: 14,
  },
  checkText: { fontSize: 10, color: colors.accentText, fontWeight: "600" },
  spark: { position: "absolute", top: 18, right: "19%" },
});
