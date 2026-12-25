import { useFonts } from "expo-font";
import { Stack } from "expo-router";
import { ShareIntentProvider } from "expo-share-intent";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { LibraryProvider } from "../state/LibraryContext";
import { ScanProvider } from "../state/ScanContext";
import { colors } from "../theme";

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    Nunito: require("../../assets/fonts/Nunito.ttf"),
  });
  if (!fontsLoaded && !fontError) return null;
  return (
    // The share-intent provider must wrap everything else (expo-share-intent requirement).
    <ShareIntentProvider>
      <SafeAreaProvider>
        <LibraryProvider>
          <ScanProvider>
            <StatusBar style="dark" />
            <Stack
              screenOptions={{
                headerShown: false,
                contentStyle: { backgroundColor: colors.background },
              }}
            />
          </ScanProvider>
        </LibraryProvider>
      </SafeAreaProvider>
    </ShareIntentProvider>
  );
}
