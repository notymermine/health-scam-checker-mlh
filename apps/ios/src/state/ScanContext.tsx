import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  ScanError,
  scanClient as defaultClient,
  type PreparedImage,
  type ScanClient,
} from "../lib/api";
import { prepareImage as defaultPrepare } from "../lib/prepareImage";
import type { ScanSource, VeriHealthScan } from "../lib/types";

export type ScanState =
  | { phase: "idle" }
  | { phase: "scanning"; imageUri: string; source: ScanSource }
  | {
      phase: "done";
      imageUri: string;
      source: ScanSource;
      result: VeriHealthScan;
    }
  | { phase: "error"; imageUri: string; source: ScanSource; error: ScanError };

interface ScanContextValue {
  state: ScanState;
  mode: ScanClient["mode"];
  start(imageUri: string, source: ScanSource): void;
  retry(): void;
  cancel(): void;
  reset(): void;
  openReport(result: VeriHealthScan): void;
}

const ScanContext = createContext<ScanContextValue | null>(null);

export interface ScanProviderProps {
  children: ReactNode;
  client?: ScanClient;
  prepare?: (uri: string) => Promise<PreparedImage>;
}

/**
 * Holds the current scan. The image stays on the device (its URI only); the
 * thumbnail and result are dropped when the user starts over.
 */
export function ScanProvider({
  children,
  client = defaultClient,
  prepare = defaultPrepare,
}: ScanProviderProps) {
  const [state, setState] = useState<ScanState>({ phase: "idle" });
  const controller = useRef<AbortController | null>(null);

  const start = useCallback(
    (imageUri: string, source: ScanSource) => {
      controller.current?.abort();
      const abort = new AbortController();
      controller.current = abort;
      setState({ phase: "scanning", imageUri, source });
      (async () => {
        try {
          const prepared = await prepare(imageUri).catch(() => {
            throw new ScanError("unsupported-image");
          });
          const result = await client.scan(prepared, source, abort.signal);
          if (!abort.signal.aborted)
            setState({ phase: "done", imageUri, source, result });
        } catch (cause) {
          if (abort.signal.aborted) return;
          const error =
            cause instanceof ScanError ? cause : new ScanError("failed");
          setState({ phase: "error", imageUri, source, error });
        }
      })();
    },
    [client, prepare],
  );

  const cancel = useCallback(() => {
    controller.current?.abort();
    controller.current = null;
    setState({ phase: "idle" });
  }, []);

  const retry = useCallback(() => {
    if (state.phase === "error") start(state.imageUri, state.source);
  }, [state, start]);

  const value = useMemo<ScanContextValue>(
    () => ({
      state,
      mode: client.mode,
      start,
      retry,
      cancel,
      reset: cancel,
      openReport: (result) => {
        controller.current?.abort();
        setState({
          phase: "done",
          result,
          source: result.source,
          imageUri: "",
        });
      },
    }),
    [state, client.mode, start, retry, cancel],
  );
  return <ScanContext.Provider value={value}>{children}</ScanContext.Provider>;
}

export function useScan(): ScanContextValue {
  const value = useContext(ScanContext);
  if (!value) throw new Error("useScan must be used inside <ScanProvider>.");
  return value;
}
