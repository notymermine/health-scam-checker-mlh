import AsyncStorage from "@react-native-async-storage/async-storage";
import { fireEvent, render, screen } from "@testing-library/react-native";
import { Text } from "react-native";
import { LibraryProvider, useLibrary } from "../src/state/LibraryContext";
import { sampleScan } from "../src/lib/sample";

jest.mock("@react-native-async-storage/async-storage", () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async () => null),
    setItem: jest.fn(async () => undefined),
  },
}));
const report = sampleScan("screenshot");
function Probe() {
  const { reports, ready, save, remove, error } = useLibrary();
  return (
    <>
      <Text>{ready ? "ready" : "loading"}</Text>
      <Text testID="count">{reports.length}</Text>
      <Text>{error}</Text>
      <Text onPress={() => void save(report)}>save</Text>
      <Text onPress={() => void remove(reports[0]?.scanId ?? "")}>remove</Text>
    </>
  );
}
beforeEach(() => jest.clearAllMocks());
it("saves a report once, restores it and removes it without storing an image", async () => {
  await render(
    <LibraryProvider>
      <Probe />
    </LibraryProvider>,
  );
  await screen.findByText("ready");
  await fireEvent.press(screen.getByText("save"));
  expect(screen.getByTestId("count")).toHaveTextContent("1");
  await fireEvent.press(screen.getByText("save"));
  expect(screen.getByTestId("count")).toHaveTextContent("1");
  const saved = jest.mocked(AsyncStorage.setItem).mock.calls[0]![1];
  expect(saved).not.toContain("imageUri");
  await screen.unmount();
  jest.mocked(AsyncStorage.getItem).mockResolvedValueOnce(saved);
  await render(
    <LibraryProvider>
      <Probe />
    </LibraryProvider>,
  );
  await screen.findByText("ready");
  expect(screen.getByTestId("count")).toHaveTextContent("1");
  await fireEvent.press(screen.getByText("remove"));
  expect(screen.getByTestId("count")).toHaveTextContent("0");
});
it("reports a failed write and allows another attempt", async () => {
  jest.mocked(AsyncStorage.setItem).mockRejectedValueOnce(new Error("disk"));
  await render(
    <LibraryProvider>
      <Probe />
    </LibraryProvider>,
  );
  await screen.findByText("ready");
  await fireEvent.press(screen.getByText("save"));
  expect(screen.getByTestId("count")).toHaveTextContent("0");
  expect(screen.getByText(/Couldn’t save/)).toBeOnTheScreen();
  await fireEvent.press(screen.getByText("save"));
  expect(screen.getByTestId("count")).toHaveTextContent("1");
});
