/**
 * The iOS share extension ("Scan with VeriHealth") opens the app with
 * `verihealth://dataUrl=…`. That isn't a route, so send it to the home screen,
 * which reads the shared image through expo-share-intent and starts the scan.
 */
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  try {
    return path.includes("dataUrl=") ? "/" : path;
  } catch {
    return "/";
  }
}
