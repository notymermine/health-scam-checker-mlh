import { SpatialBackground } from "../components/SpatialBackground";
import { useEffect, useRef } from "react";
import { Ionicons } from "@expo/vector-icons";
import { Redirect, useRouter } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { Image, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ScanSweep } from "../components/Motion";
import { Dashboard } from "../components/Dashboard";
import { AppHeader, Button, SampleBanner } from "../components/ui";
import { useLibrary } from "../state/LibraryContext";
import { AnalysisProgress } from "../components/AnalysisProgress";
import { useScan } from "../state/ScanContext";
import { colors, radius, typography } from "../theme";

export default function ScanScreen() {
  const router = useRouter();
  const { state, cancel, retry, mode } = useScan();
  const library = useLibrary();
  const autoSaved = useRef(new Set<string>());
  useEffect(() => {
    if (
      state.phase !== "done" ||
      !library.ready ||
      library.error ||
      state.result.processing.mock
    )
      return;
    const result = state.result;
    const verified = [
      result.regulatoryCheck,
      result.complaintsCheck,
      result.clinicalEvidenceCheck,
    ].every((finding) => finding?.status === "verified");
    if (
      !verified ||
      autoSaved.current.has(result.scanId) ||
      library.reports.some((report) => report.scanId === result.scanId)
    )
      return;
    autoSaved.current.add(result.scanId);
    void library.save(result);
  }, [state, library]);

  const leave = () => {
    cancel();
    if (router.canGoBack()) router.back();
    else router.replace("/");
  };

  if (state.phase === "idle") return <Redirect href="/" />;

  if (state.phase === "done") {
    return (
      <SafeAreaView style={styles.screen} edges={["top", "bottom"]}>
        <SpatialBackground />
        {library.error && <SampleBanner text={library.error} />}
        <Dashboard
          scan={state.result}
          imageUri={state.imageUri}
          onBack={leave}
          onFullReport={() => router.push("/report")}
          onSave={() => void library.save(state.result)}
          saved={library.reports.some(
            (report) => report.scanId === state.result.scanId,
          )}
          onOpenCheck={(id) =>
            router.push({ pathname: "/check/[id]", params: { id } })
          }
          onOpenLink={(url) => void WebBrowser.openBrowserAsync(url)}
        />
      </SafeAreaView>
    );
  }

  const what = state.source === "camera" ? "photo" : "screenshot";
  return (
    <SafeAreaView style={styles.screen} edges={["top", "bottom"]}>
      <SpatialBackground />
      <AppHeader onBack={leave} />
      <ScrollView contentContainerStyle={styles.center}>
        <View style={{ overflow: "hidden", borderRadius: radius.card }}>
          <Image
            source={{ uri: state.imageUri }}
            style={styles.preview}
            resizeMode="contain"
            accessibilityLabel={`Your ${what}`}
          />
          {state.phase === "scanning" && <ScanSweep />}
        </View>
        {state.phase === "scanning" ? (
          <AnalysisProgress sample={mode === "sample"} onCancel={leave} />
        ) : (
          <View style={styles.status} accessibilityRole="alert">
            <Ionicons
              name="alert-circle"
              size={40}
              color={colors.warningText}
            />
            <Text style={styles.title}>Couldn’t finish the scan</Text>
            <Text style={styles.body}>{state.error.message}</Text>
            <View style={styles.buttons}>
              <Button label="Try again" icon="refresh" onPress={retry} />
              <Button
                label="Choose another image"
                variant="secondary"
                onPress={leave}
              />
            </View>
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  center: {
    paddingBottom: 24,
    width: "100%",
    maxWidth: 640,
    alignSelf: "center",
    paddingHorizontal: 20,
    paddingTop: 8,
    gap: 24,
  },
  preview: {
    width: "100%",
    height: 260,
    borderRadius: radius.card,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  status: { alignItems: "center", gap: 12 },
  title: {
    color: colors.text,
    fontFamily: typography.family,
    fontSize: 20,
    fontWeight: "800",
    textAlign: "center",
  },
  body: {
    color: colors.muted,
    fontFamily: typography.family,
    fontSize: 18,
    lineHeight: 26,
    textAlign: "center",
    marginBottom: 8,
  },
  buttons: { alignSelf: "stretch", gap: 12 },
});
