import { priceRequestBody, type PriceRequest, type PriceRequestItem } from "@/lib/imports/privacy";
import type { AppliedPrice } from "@/lib/imports/desk-channel";

type Attempt = { body: PriceRequest; signature: string };

export function priceSelectionSignature(vendorId: string, items: readonly PriceRequestItem[]) {
  const sorted = [...items].sort((a, b) => a.id.localeCompare(b.id));
  return JSON.stringify([vendorId, sorted.map(({ id, revision, priceCents, confirmExtreme }) => (
    [id, revision, priceCents, confirmExtreme]
  ))]);
}

/** Reuse the body for a retry of the active check, never across checks. */
export function priceCheckAttempt(vendorId: string, items: readonly PriceRequestItem[], previous: Attempt | null) {
  const signature = priceSelectionSignature(vendorId, items);
  if (previous?.signature === signature) return previous;
  const body = priceRequestBody({ vendorId, items, requestKey: crypto.randomUUID() });
  return { body, signature };
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const revision = /^[a-f0-9]{32}$/;

export type SaveReceipt = { items: AppliedPrice[]; changed: number; replay: boolean };

export function parseSaveReceipt(data: unknown, replay = false): SaveReceipt | null {
  if (!data || typeof data !== "object") return null;
  const row = data as { changed?: unknown; items?: unknown; replay?: unknown };
  if (typeof row.changed !== "number" || !Number.isInteger(row.changed) || row.changed < 0 || row.changed > 80) return null;
  if (!Array.isArray(row.items) || row.items.length > 80) return null;
  const items: AppliedPrice[] = [];
  for (const item of row.items) {
    if (!item || typeof item !== "object") return null;
    if (typeof item.id !== "string" || !uuid.test(item.id) || typeof item.revision !== "string" || !revision.test(item.revision)) return null;
    if (item.priceCents === null) continue;
    if (typeof item.priceCents !== "number" || !Number.isInteger(item.priceCents)) return null;
    items.push({ id: item.id.toLowerCase(), priceCents: item.priceCents, revision: item.revision });
  }
  return { items, changed: row.changed, replay: replay || row.replay === true };
}

async function postJson(send: typeof fetch, path: string, body: unknown) {
  const response = await send(`/api/owner-import/${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  });
  return { status: response.status, ok: response.ok, data: await response.json() as unknown };
}

/** Commit responses, including invalid JSON and timeouts, can arrive after the write. */
export async function saveCheckedPrices(
  body: PriceRequest,
  proof: unknown,
  alreadyUncertain: boolean,
  send = fetch,
  wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
): Promise<{ kind: "saved"; receipt: SaveReceipt } | { kind: "rejected"; message: string } | { kind: "unconfirmed" }> {
  let rejection: string | null = null;
  try {
    const saved = await postJson(send, "commit", { ...body, proof });
    const receipt = saved.ok && parseSaveReceipt(saved.data);
    if (receipt) return { kind: "saved", receipt };
    if (!alreadyUncertain && saved.status >= 400 && saved.status < 500 && saved.data && typeof saved.data === "object" && "error" in saved.data) {
      const { error } = saved.data;
      if (typeof error === "string" && error && error !== "Those prices were not saved.") rejection = error;
    }
  } catch {
    // The prices may already be saved. Look up this operation's receipt.
  }

  for (const delay of [0, 250, 750]) {
    if (delay) await wait(delay);
    try {
      const saved = await postJson(send, "receipt", { vendorId: body.vendorId, requestKey: body.requestKey });
      if (!saved.ok) continue;
      const receipt = parseSaveReceipt(saved.data, true);
      if (receipt) return { kind: "saved", receipt };
    } catch {
      // The next lookup may succeed after a transient failure.
    }
  }

  return rejection ? { kind: "rejected", message: rejection } : { kind: "unconfirmed" };
}
