import { SpatialBackground } from "../components/SpatialBackground";
import { Ionicons } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";
import { useRouter } from "expo-router";
import { useShareIntentContext } from "expo-share-intent";
import { useEffect, useState } from "react";
import {
  Linking,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { BottomNav } from "../components/BottomNav";
import { WelcomePhoto } from "../components/WelcomePhoto";
import { Reveal } from "../components/Motion";
import { AppHeader, Button, Logo } from "../components/ui";
import { sampleScan } from "../lib/sample";
import type { ScanSource } from "../lib/types";
import { useScan } from "../state/ScanContext";
import { colors, radius, elevation, typography } from "../theme";

export default function Home() {
  const router = useRouter();
  const [url, setUrl] = useState("");
  const { start, mode, openReport } = useScan();
  const { hasShareIntent, shareIntent, resetShareIntent } =
    useShareIntentContext();
  const [message, setMessage] = useState<{
    text: string;
    settings?: boolean;
  } | null>(null);

  const scan = (uri: string, source: ScanSource) => {
    setMessage(null);
    start(uri, source);
    router.push("/scan");
  };

  // Arriving from the iOS share sheet ("Scan with VeriHealth").
  useEffect(() => {
    if (!hasShareIntent) return;
    const image = shareIntent.files?.find((file) =>
      file.mimeType?.startsWith("image/"),
    );
    // Native share intents are external events; consume each delivered image once.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (image) scan(image.path, "screenshot");
    else
      setMessage({
        text: "VeriHealth can only check images. Share a screenshot instead.",
      });
    resetShareIntent();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasShareIntent]);

  const takePhoto = async () => {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) {
      setMessage({
        text: "Camera access is off. Allow it in Settings to take a photo.",
        settings: Platform.OS !== "web",
      });
      return;
    }
    const result = await ImagePicker.launchCameraAsync({
      mediaTypes: ["images"],
      quality: 1,
    });
    if (!result.canceled && result.assets[0])
      scan(result.assets[0].uri, "camera");
  };

  const chooseScreenshot = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      quality: 1,
    });
    if (!result.canceled && result.assets[0])
      scan(result.assets[0].uri, "screenshot");
  };

  return (
    <SafeAreaView style={styles.screen} edges={["top", "bottom"]}>
      <SpatialBackground />
      <AppHeader />
      <ScrollView contentContainerStyle={styles.content}>
        <Reveal>
          <View style={styles.hero}>
            <Text style={styles.eyebrow}>HERE TO HELP YOU</Text>
            <Text style={styles.title}>
              {"Health questions?\nLet’s look together."}
            </Text>
            <WelcomePhoto />
            <Text style={styles.subtitle}>
              From a supplement label to a bold health claim. Bring it here.
              We’ll help you look at the evidence.
            </Text>
          </View>
        </Reveal>

        <Reveal delay={120}>
          <View style={styles.actions}>
            <Button
              label="Scan Product"
              icon="camera-outline"
              onPress={takePhoto}
            />
            <Button
              label="Import a screenshot"
              icon="images-outline"
              variant="secondary"
              onPress={chooseScreenshot}
            />
          </View>
        </Reveal>

        <Button
          label="Explore a sample report"
          icon="arrow-forward-circle-outline"
          variant="secondary"
          onPress={() => {
            openReport(sampleScan("screenshot"));
            router.push("/scan");
          }}
        />
        <View style={styles.urlCard}>
          <Text style={styles.urlTitle}>Have a link instead?</Text>
          <TextInput
            value={url}
            onChangeText={setUrl}
            placeholder="Paste an article or product URL"
            placeholderTextColor={colors.faint}
            autoCapitalize="none"
            keyboardType="url"
            accessibilityLabel="Article or product URL"
            style={styles.urlInput}
          />
          <Text style={styles.urlNote}>
            Link analysis is coming soon. For now, open the page and import a
            screenshot.
          </Text>
          <Button
            label="Open link to capture"
            icon="open-outline"
            variant="secondary"
            disabled={!url.trim()}
            onPress={() => {
              try {
                const parsed = new URL(url);
                if (!["https:", "http:"].includes(parsed.protocol))
                  throw new Error();
                void Linking.openURL(parsed.href).catch(() =>
                  setMessage({
                    text: "Couldn’t open this link. Check the address and try again.",
                  }),
                );
              } catch {
                setMessage({
                  text: "Enter a complete web address starting with https://.",
                });
              }
            }}
          />
        </View>
        {message && (
          <View style={styles.message} accessibilityRole="alert">
            <Ionicons
              name="alert-circle"
              size={18}
              color={colors.warningText}
            />
            <View style={{ flex: 1, gap: 6 }}>
              <Text style={styles.messageText}>{message.text}</Text>
              {message.settings && (
                <Button
                  label="Open Settings"
                  icon="settings-outline"
                  variant="secondary"
                  onPress={() => void Linking.openSettings()}
                />
              )}
            </View>
          </View>
        )}

        <View style={styles.tip}>
          <Ionicons name="share-outline" size={20} color={colors.accent} />
          <Text style={styles.tipText}>
            Seeing a claim in Instagram, TikTok or Facebook? Take a screenshot,
            tap it, then choose{" "}
            <Text style={styles.tipStrong}>Share › Scan with VeriHealth</Text>.
          </Text>
        </View>

        <View style={styles.footer}>
          <Logo size={14} />
          <Text style={styles.footerText}>
            {mode === "sample"
              ? "Preview mode: results are sample data until the scan engines are connected."
              : "VeriHealth doesn't store your image. Its text is read by a free AI service, which may keep it under its own terms, so use test screenshots."}
          </Text>
        </View>
      </ScrollView>
      <BottomNav active="scan" />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: {
    paddingHorizontal: 24,
    paddingBottom: 32,
    gap: 20,
    width: "100%",
    maxWidth: 680,
    alignSelf: "center",
  },
  eyebrow: {
    color: colors.accent,
    fontFamily: typography.family,
    fontSize: 14,
    letterSpacing: 2,
    fontWeight: "800",
    marginTop: 12,
  },
  hero: { alignItems: "center", gap: 12, paddingTop: 16 },
  heroIcon: {
    width: 84,
    height: 84,
    borderRadius: 24,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(79, 227, 211, 0.1)",
    borderWidth: 1.5,
    borderColor: colors.accent,
  },
  urlCard: {
    ...elevation,
    backgroundColor: colors.surface,
    padding: 20,
    borderRadius: radius.card,
    gap: 12,
    borderWidth: 1,
    borderColor: colors.border,
  },
  urlTitle: {
    fontFamily: typography.family,
    fontSize: 17,
    fontWeight: "700",
    color: colors.text,
  },
  urlInput: {
    minHeight: 64,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 12,
    color: colors.text,
    fontFamily: typography.family,
    fontSize: 18,
    backgroundColor: colors.background,
  },
  urlNote: {
    fontFamily: typography.family,
    fontSize: 16,
    lineHeight: 24,
    color: colors.muted,
  },
  title: {
    color: colors.text,
    fontFamily: typography.family,
    fontSize: 34,
    fontWeight: "800",
    textAlign: "center",
  },
  subtitle: {
    color: colors.muted,
    fontFamily: typography.family,
    fontSize: 18,
    lineHeight: 26,
    textAlign: "center",
  },
  actions: { gap: 12 },
  message: {
    flexDirection: "row",
    gap: 10,
    padding: 12,
    borderRadius: 24,
    backgroundColor: colors.warningTint,
    borderWidth: 1,
    borderColor: colors.warning,
  },
  messageText: {
    color: colors.warningText,
    fontFamily: typography.family,
    fontSize: 18,
    lineHeight: 24,
  },
  settingsLink: {
    color: colors.accent,
    fontWeight: "700",
    fontFamily: typography.family,
    fontSize: 18,
  },
  tip: {
    flexDirection: "row",
    gap: 12,
    padding: 14,
    borderRadius: radius.card,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  tipText: {
    color: colors.muted,
    fontFamily: typography.family,
    fontSize: 18,
    lineHeight: 24,
    flex: 1,
  },
  tipStrong: { color: colors.text, fontWeight: "700" },
  footer: { alignItems: "center", gap: 8, marginTop: 4 },
  footerText: {
    color: colors.faint,
    fontFamily: typography.family,
    fontSize: 16,
    textAlign: "center",
    lineHeight: 24,
  },
});
