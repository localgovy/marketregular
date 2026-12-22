import { parseDelimited, type DelimitedResult } from "@/lib/imports/sources/delimited";
import { MAX_IMPORT_MS } from "@/lib/imports/sources/limits";

export type DelimitedSpawn = (text: string, signal: AbortSignal) => Promise<DelimitedResult>;

function workerSpawn(text: string, signal: AbortSignal) {
  return new Promise<DelimitedResult>((resolve) => {
    if (signal.aborted) {
      resolve({ ok: false, error: "Cancelled." });
      return;
    }
    const worker = new Worker(new URL("./reader.worker.ts", import.meta.url), { type: "module" });
    const timer = setTimeout(() => finish({ ok: false, error: "This sheet took too long to read." }), MAX_IMPORT_MS);
    const finish = (result: DelimitedResult) => {
      clearTimeout(timer);
      worker.terminate();
      resolve(result);
    };
    signal.addEventListener("abort", () => finish({ ok: false, error: "Cancelled." }), { once: true });
    worker.onmessage = (event: MessageEvent<DelimitedResult>) => finish(event.data);
    worker.onerror = () => finish({ ok: false, error: "That file could not be read." });
    worker.postMessage({ text });
  });
}

/** One parser at a time. Cancelling terminates it and drops the source text. */
export async function readDelimited(text: string, signal?: AbortSignal, spawn?: DelimitedSpawn) {
  const controller = new AbortController();
  const onAbort = () => controller.abort();
  signal?.addEventListener("abort", onAbort, { once: true });
  if (signal?.aborted) return { ok: false, error: "Cancelled." } satisfies DelimitedResult;
  try {
    if (spawn) return await spawn(text, controller.signal);
    if (typeof Worker === "undefined") return parseDelimited(text);
    return await workerSpawn(text, controller.signal);
  } finally {
    signal?.removeEventListener("abort", onAbort);
  }
}
