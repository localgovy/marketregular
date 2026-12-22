import { parseDelimited } from "@/lib/imports/sources/delimited";

const scope = globalThis as unknown as {
  onmessage: ((event: MessageEvent<{ text?: unknown }>) => void) | null;
  postMessage: (message: unknown) => void;
};

scope.onmessage = (event) => {
  const text = event.data?.text;
  if (typeof text !== "string") {
    scope.postMessage({ ok: false, error: "That file could not be read." });
    return;
  }
  scope.postMessage(parseDelimited(text));
};
