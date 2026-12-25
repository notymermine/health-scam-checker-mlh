import { useMemo } from "react";
import { Redirect, useLocalSearchParams, useRouter } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { ScrollView } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { CheckReport } from "../../components/CheckReport";
import { reportStyles as styles } from "../../components/reportStyles";
import { SpatialBackground } from "../../components/SpatialBackground";
import { AppHeader, SampleBanner } from "../../components/ui";
import { dashboardCards } from "../../lib/present";
import { sampleScan } from "../../lib/sample";
import { useScan } from "../../state/ScanContext";

export default function CheckDetail() {
  const router = useRouter();
  const { id, preview } = useLocalSearchParams<{
    id: string;
    preview?: string;
  }>();
  const { state } = useScan();
  const previewScan = useMemo(() => sampleScan("screenshot"), []);
  const scan =
    preview === "1"
      ? previewScan
      : state.phase === "done"
        ? state.result
        : undefined;
  if (!scan) return <Redirect href="/" />;
  const card = dashboardCards(scan).find((c) => c.id === id);
  if (!card) return <Redirect href="/scan" />;
  return (
    <SafeAreaView style={styles.screen} edges={["top", "bottom"]}>
      <SpatialBackground />
      <AppHeader
        onBack={() =>
          router.canGoBack() ? router.back() : router.replace("/")
        }
      />
      <ScrollView contentContainerStyle={styles.content}>
        {scan.processing.mock && (
          <SampleBanner text="Sample data · scan engines not connected" />
        )}
        <CheckReport
          card={card}
          clinicalSummary={scan.clinicalSummary}
          sample={scan.processing.mock}
          onOpenLink={(url) => void WebBrowser.openBrowserAsync(url)}
        />
      </ScrollView>
    </SafeAreaView>
  );
}
