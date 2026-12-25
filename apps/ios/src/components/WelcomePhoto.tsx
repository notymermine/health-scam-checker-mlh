import { Image, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { colors, elevation, typography } from "../theme";

export function WelcomePhoto() {
  return (
    <View style={s.scene}>
      <View style={s.halo} />
      <View style={s.photoMask}>
        <Image
          source={require("../../assets/images/welcome-seniors.png")}
          style={s.photo}
          accessibilityLabel="Two older friends smiling as they look at a phone together"
          resizeMode="cover"
        />
      </View>
      <View style={s.note}>
        <View style={s.icon}>
          <Ionicons name="heart" size={26} color={colors.accent} />
        </View>
        <Text style={s.noteText}>
          {"A little clarity.\nA lot of reassurance."}
        </Text>
      </View>
    </View>
  );
}
const s = StyleSheet.create({
  scene: { width: "100%", height: 240, marginVertical: 12 },
  halo: {
    position: "absolute",
    top: 8,
    right: -12,
    bottom: 24,
    left: 16,
    borderRadius: 100,
    backgroundColor: colors.mint,
    transform: [{ rotate: "5deg" }],
  },
  photoMask: {
    flex: 1,
    marginBottom: 28,
    overflow: "hidden",
    borderTopLeftRadius: 90,
    borderTopRightRadius: 42,
    borderBottomLeftRadius: 42,
    borderBottomRightRadius: 100,
    borderWidth: 5,
    borderColor: colors.surface,
  },
  photo: { width: "100%", height: "100%" },
  note: {
    ...elevation,
    position: "absolute",
    bottom: 0,
    alignSelf: "center",
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: colors.surface,
    paddingVertical: 14,
    paddingHorizontal: 22,
    borderRadius: 30,
  },
  icon: {
    backgroundColor: colors.mint,
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: "center",
    justifyContent: "center",
  },
  noteText: {
    fontFamily: typography.family,
    fontSize: 18,
    lineHeight: 24,
    fontWeight: "800",
    color: colors.text,
  },
});
