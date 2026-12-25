import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import type { VeriHealthScan } from "../lib/types";

const KEY = "verihealth.library.v1";
interface LibraryValue {
  reports: VeriHealthScan[];
  ready: boolean;
  error: string | null;
  save: (scan: VeriHealthScan) => Promise<boolean>;
  remove: (id: string) => Promise<void>;
}
const LibraryContext = createContext<LibraryValue | null>(null);
export function LibraryProvider({ children }: { children: ReactNode }) {
  const [reports, setReports] = useState<VeriHealthScan[]>([]);
  const [ready, setReady] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(KEY)
      .then((raw) => {
        const parsed: unknown = raw ? JSON.parse(raw) : [];
        if (
          !Array.isArray(parsed) ||
          parsed.some(
            (item) =>
              !item ||
              typeof item.scanId !== "string" ||
              !Array.isArray(item.capturedClaims) ||
              !item.processing,
          )
        )
          throw new Error();
        if (active) setReports(parsed);
      })
      .catch(() => {
        if (active) {
          setLoadFailed(true);
          setError(
            "Your saved reports couldn’t be loaded. Try reopening the app.",
          );
        }
      })
      .finally(() => {
        if (active) setReady(true);
      });
    return () => {
      active = false;
    };
  }, []);
  const write = async (next: VeriHealthScan[]) => {
    try {
      await AsyncStorage.setItem(KEY, JSON.stringify(next));
      setReports(next);
      setError(null);
      return true;
    } catch {
      setError("Couldn’t save this change on your device. Please try again.");
      return false;
    }
  };
  return (
    <LibraryContext.Provider
      value={{
        reports,
        ready,
        error,
        save: async (scan) => {
          if (!ready || loadFailed) return false;
          // Persist only report data. Uploaded images and their local URIs are never stored.
          return write(
            [scan, ...reports.filter((r) => r.scanId !== scan.scanId)].slice(
              0,
              100,
            ),
          );
        },
        remove: async (id) => {
          if (!ready || loadFailed) return;
          await write(reports.filter((r) => r.scanId !== id));
        },
      }}
    >
      {children}
    </LibraryContext.Provider>
  );
}
export function useLibrary() {
  const value = useContext(LibraryContext);
  if (!value) throw new Error("LibraryProvider is missing");
  return value;
}
