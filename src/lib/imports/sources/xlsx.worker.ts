import { parseXlsx } from "@/lib/imports/sources/xlsx";

const scope = globalThis as unknown as {
  onmessage: ((event: MessageEvent<{ buffer?: unknown; sheetIndex?: unknown }>) => void) | null;
  postMessage: (message: unknown) => void;
};

scope.onmessage = (event) => {
  const buffer = event.data?.buffer;
  const sheetIndex = event.data?.sheetIndex;
  if (!(buffer instanceof ArrayBuffer)) {
    scope.postMessage({ ok: false, error: "That file could not be read." });
    return;
  }
  void parseXlsx(buffer, Date.now, typeof sheetIndex === "number" ? { sheetIndex } : {}).then(
    (result) => scope.postMessage(result),
    () => scope.postMessage({ ok: false, error: "That file could not be read." }),
  );
};
