import { commitRequestSchema, priceRequestSchema, receiptRequestSchema } from "@/lib/imports/schema";

export const MAX_IMPORT_REQUEST_BYTES = 64 * 1024;

export function sameOrigin(origin: string | null, host: string | null) {
  if (!origin || !host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

async function readRaw(request: Request) {
  if (request.method !== "POST") return { ok: false as const, status: 405, error: "Not found." };
  if (!sameOrigin(request.headers.get("origin"), request.headers.get("host"))) {
    return { ok: false as const, status: 403, error: "Not found." };
  }
  if (request.headers.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase() !== "application/json") {
    return { ok: false as const, status: 415, error: "Not found." };
  }
  const tooLarge = { ok: false as const, status: 413, error: "Choose fewer prices." };
  if (Number(request.headers.get("content-length")) > MAX_IMPORT_REQUEST_BYTES) {
    return tooLarge;
  }
  const reader = request.body?.getReader();
  if (!reader) {
    return { ok: false as const, status: 400, error: "Those prices could not be checked." };
  }
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0;
  let text = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_IMPORT_REQUEST_BYTES) {
        void reader.cancel().catch(() => undefined);
        return tooLarge;
      }
      text += decoder.decode(value, { stream: true });
    }
    return { ok: true as const, json: JSON.parse(text + decoder.decode()) as unknown };
  } catch {
    void reader.cancel().catch(() => undefined);
    return { ok: false as const, status: 400, error: "Those prices could not be checked." };
  } finally {
    reader.releaseLock();
  }
}

export async function readPriceRequest(request: Request) {
  const raw = await readRaw(request);
  if (!raw.ok) return raw;
  const parsed = priceRequestSchema.safeParse(raw.json);
  if (!parsed.success) return { ok: false as const, status: 400, error: "Those prices could not be checked." };
  return { ok: true as const, body: parsed.data };
}

export async function readCommitRequest(request: Request) {
  const raw = await readRaw(request);
  if (!raw.ok) return raw;
  const parsed = commitRequestSchema.safeParse(raw.json);
  if (!parsed.success) return { ok: false as const, status: 400, error: "Those prices could not be checked." };
  return { ok: true as const, body: parsed.data };
}

export async function readReceiptRequest(request: Request) {
  const raw = await readRaw(request);
  if (!raw.ok) return raw;
  const parsed = receiptRequestSchema.safeParse(raw.json);
  if (!parsed.success) return { ok: false as const, status: 400, error: "That import could not be opened." };
  return { ok: true as const, body: parsed.data };
}

export function importJson(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}
