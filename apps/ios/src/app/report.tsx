import { useMemo } from "react";
import { Redirect, useLocalSearchParams, useRouter } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { CheckReport } from "../components/CheckReport";
import { reportStyles as s } from "../components/reportStyles";
import { ReviewSummary } from "../components/ReviewSummary";
import { SpatialBackground } from "../components/SpatialBackground";
import { AppHeader, SampleBanner } from "../components/ui";
import { assessment } from "../components/TrustOverview";
import { dashboardCards, productLabel } from "../lib/present";
import { sampleScan } from "../lib/sample";
import { useScan } from "../state/ScanContext";

export default function FullReport() {
  const { state } = useScan();
  const router = useRouter();
  const { preview } = useLocalSearchParams<{ preview?: string }>();
  const previewScan = useMemo(() => sampleScan("screenshot"), []);
  const scan =
    preview === "1"
      ? previewScan
      : state.phase === "done"
        ? state.result
        : undefined;
  if (!scan) return <Redirect href="/" />;
  return (
    <SafeAreaView style={s.screen} edges={["top", "bottom"]}>
      <SpatialBackground />
      <AppHeader
        onBack={() =>
          router.canGoBack() ? router.back() : router.replace("/")
        }
      />
      <ScrollView contentContainerStyle={s.content}>
        <Text style={s.kicker}>THE DETAILS BEHIND YOUR REPORT</Text>
        <Text style={s.title} accessibilityRole="header">
          Full Report
        </Text>
        <Text style={s.body}>
          {productLabel(scan).name ?? "Product not identified"}
        </Text>
        {scan.processing.mock && (
          <SampleBanner text="Sample data · scan engines not connected" />
        )}
        <ReviewSummary scan={scan} onOpenLink={(url) => void WebBrowser.openBrowserAsync(url)} />
        <View style={s.card}>
          <Text style={s.heading} accessibilityRole="header">
            Assessment summary
          </Text>
          <Text style={s.body}>{assessment(scan).text}</Text>
        </View>
        {dashboardCards(scan).map((card) => (
          <CheckReport
            key={card.id}
            card={card}
            clinicalSummary={scan.clinicalSummary}
            sample={scan.processing.mock}
            onOpenLink={(url) => void WebBrowser.openBrowserAsync(url)}
          />
        ))}
        <Text style={s.meta}>
          VeriHealth helps you understand public evidence. It does not provide
          medical advice or determine product safety.
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}
