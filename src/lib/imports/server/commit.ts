import { createHash } from "node:crypto";
import type { MenuIdentity } from "@/lib/imports/prices";
import { priceDigest } from "@/lib/imports/server/hashes";
import { importAccess } from "@/lib/imports/server/access";
import { admitImportActor } from "@/lib/imports/server/gate";
import { importPreviewEnabled, importPriceWritesEnabled, importProofKey } from "@/lib/imports/server/flags";
import { invalidateImportedVendor } from "@/lib/imports/server/invalidate";
import { compareOwnedPrices } from "@/lib/imports/server/preview";
import { commitProofAccepts, signImportProof } from "@/lib/imports/server/proof";
import { importJson, readCommitRequest, readPriceRequest, readReceiptRequest } from "@/lib/imports/server/request";
import { writableUserError } from "@/lib/writable-user";
import { createServiceClient } from "@/lib/supabase/admin";
import { createAuthedServerClient } from "@/lib/supabase/server";

function ownerKey(actorId: string) {
  return createHash("sha256").update(`owner:${actorId.toLowerCase()}`).digest("hex");
}

async function actor(vendorId: string, intent: "preview" | "commit" | "receipt") {
  const { supabase, user } = await createAuthedServerClient();
  if (!supabase || !user) return { ok: false as const, response: importJson({ error: "Sign in first." }, 401) };
  const access = importAccess({
    userId: user.id,
    mustSetPassword: writableUserError(user) === "Set a password first.",
    preview: importPreviewEnabled(vendorId),
    writes: importPriceWritesEnabled(vendorId),
    ownsVendor: true,
    intent,
  });
  if (!access.ok) return { ok: false as const, response: importJson({ error: access.error }, access.status) };
  const owned = await supabase.rpc("owns_vendor", { p_id: vendorId });
  const service = createServiceClient();
  if (!service) return { ok: false as const, response: importJson({ error: "Import is not available." }, 503) };
  let published = false;
  if (!owned.error && owned.data === true) {
    const vendor = await service.from("vendors").select("claimed_by,status").eq("id", vendorId).maybeSingle();
    published = vendor.data?.claimed_by === user.id && vendor.data?.status === "published";
  }
  let probeError = false;
  const admitted = await admitImportActor({
    ownsVendor: !owned.error && owned.data === true,
    published,
    takeProbe: async () => {
      const slot = await service.rpc("take_import_probe", { p_actor: user.id });
      if (slot.error) {
        probeError = true;
        return false;
      }
      return slot.data === true;
    },
  });
  if (!admitted.ok) {
    if (probeError) return { ok: false as const, response: importJson({ error: "Import is not available." }, 503) };
    return { ok: false as const, response: importJson({ error: admitted.error }, admitted.status) };
  }
  return { ok: true as const, user, service };
}

async function menuRows(
  service: NonNullable<ReturnType<typeof createServiceClient>>,
  vendorId: string,
  actorId: string,
) {
  const vendor = await service.from("vendors").select("claimed_by,status").eq("id", vendorId).maybeSingle();
  if (vendor.error || vendor.data?.claimed_by !== actorId || vendor.data?.status !== "published") return null;
  const menus = await service
    .from("vendor_menus")
    .select("id,name,price_cents,for_sale,contains_alcohol,product_category")
    .eq("vendor_id", vendorId);
  if (menus.error || !vendor.data) return null;
  const rows: MenuIdentity[] = [];
  for (const row of menus.data ?? []) {
    if (typeof row.id !== "string" || typeof row.name !== "string") continue;
    rows.push({
      id: row.id,
      name: row.name,
      priceCents: typeof row.price_cents === "number" ? row.price_cents : null,
      forSale: row.for_sale === true,
      containsAlcohol: row.contains_alcohol === true,
      productCategory: typeof row.product_category === "string" ? row.product_category : null,
    });
  }
  return rows;
}

function savedPriceItems(data: unknown) {
  if (!data || typeof data !== "object" || !("items" in data) || !Array.isArray(data.items)) return null;
  const items: { id: string; priceCents: number | null; revision: string }[] = [];
  for (const item of data.items) {
    if (!item || typeof item !== "object") return null;
    const row = item as { id?: unknown; priceCents?: unknown; revision?: unknown };
    if (typeof row.id !== "string" || typeof row.revision !== "string" || !/^[a-f0-9]{32}$/.test(row.revision)) {
      return null;
    }
    if (row.priceCents !== null && (typeof row.priceCents !== "number" || !Number.isInteger(row.priceCents))) return null;
    items.push({ id: row.id, priceCents: row.priceCents, revision: row.revision });
  }
  return items;
}

async function publishedMarketPaths(
  service: NonNullable<ReturnType<typeof createServiceClient>>,
  vendorId: string,
) {
  const stalls = await service.from("published_stalls").select("market_id").eq("vendor_id", vendorId);
  if (stalls.error || !stalls.data?.length) return [];
  const ids = [...new Set(stalls.data.flatMap((row) => (typeof row.market_id === "string" ? [row.market_id] : [])))];
  if (!ids.length) return [];
  const markets = await service.from("published_markets").select("slug").in("id", ids);
  if (markets.error || !markets.data) return [];
  return markets.data.flatMap((row) => (typeof row.slug === "string" && row.slug ? [`/markets/${row.slug}`] : []));
}

async function refreshPublicPrices(service: NonNullable<ReturnType<typeof createServiceClient>>, vendorId: string) {
  let slug: string | null = null;
  let markets: string[] = [];
  try {
    const [vendor, paths] = await Promise.all([
      service.from("vendors").select("slug,status").eq("id", vendorId).maybeSingle(),
      publishedMarketPaths(service, vendorId),
    ]);
    slug = vendor.data?.status === "published" && typeof vendor.data?.slug === "string" ? vendor.data.slug : null;
    markets = paths;
  } catch {
    // At minimum expire the data tags, even if a listing lookup is unavailable.
  }
  invalidateImportedVendor(vendorId, slug, markets);
}

export async function previewImport(request: Request) {
  const body = await readPriceRequest(request);
  if (!body.ok) return importJson({ error: body.error }, body.status);
  const gate = await actor(body.body.vendorId, "preview");
  if (!gate.ok) return gate.response;
  const key = importProofKey();
  if (!key) return importJson({ error: "Import is not available." }, 503);
  const menu = await menuRows(gate.service, body.body.vendorId, gate.user.id);
  if (!menu) return importJson({ error: "Not found." }, 404);
  const compared = compareOwnedPrices({ rows: menu, items: body.body.items });
  if (!compared.ok) return importJson({ error: compared.error }, 409);
  return importJson({
    proof: signImportProof({
      actorId: gate.user.id,
      vendorId: body.body.vendorId,
      requestKey: body.body.requestKey,
      items: compared.items,
    }, key),
    items: compared.items.map((item) => ({
      id: item.id,
      currentCents: item.currentCents,
      priceCents: item.priceCents,
      changed: item.changed,
    })),
  });
}

export async function commitImport(request: Request) {
  const body = await readCommitRequest(request);
  if (!body.ok) return importJson({ error: body.error }, body.status);
  const gate = await actor(body.body.vendorId, "commit");
  if (!gate.ok) return gate.response;
  const key = importProofKey();
  if (!key) return importJson({ error: "Import is not available." }, 503);
  if (!commitProofAccepts(body.body.proof, {
    actorId: gate.user.id,
    vendorId: body.body.vendorId,
    requestKey: body.body.requestKey,
    items: body.body.items,
  }, key)) {
    return importJson({ error: "Those prices were not saved." }, 409);
  }
  // The proof binds the tested selection. The RPC compares again under locks,
  // after receipt lookup, so an exact retry can succeed after rows have changed.
  const saved = await gate.service.rpc("commit_vendor_import_prices", {
    p_actor: gate.user.id,
    p_vendor_id: body.body.vendorId,
    p_idempotency_key: body.body.requestKey,
    p_digest: priceDigest(body.body.items),
    p_owner_key: ownerKey(gate.user.id),
    p_items: body.body.items.map((item) => ({
      id: item.id.toLowerCase(),
      revision: item.revision,
      priceCents: item.priceCents,
      confirmExtreme: item.confirmExtreme,
    })),
  });
  if (saved.error) {
    if (saved.error.code === "42501") return importJson({ error: "Not found." }, 404);
    if (saved.error.code === "P0001") {
      if (saved.error.message === "Wait a bit, then try again") {
        return importJson({ error: "Wait a bit, then try again." }, 429);
      }
      return importJson({ error: "Reload this menu and check the prices again." }, 409);
    }
    return importJson({ error: "The save could not be confirmed." }, 503);
  }
  const changed = saved.data?.changed;
  const items = savedPriceItems(saved.data);
  if (typeof changed !== "number" || !Number.isInteger(changed) || changed < 0 || !items) {
    return importJson({ error: "The save could not be confirmed." }, 503);
  }
  if (changed > 0) await refreshPublicPrices(gate.service, body.body.vendorId);
  return importJson({
    changed,
    replay: saved.data?.replay === true,
    items,
  });
}

export async function readImportReceipt(request: Request) {
  const body = await readReceiptRequest(request);
  if (!body.ok) return importJson({ error: body.error }, body.status);
  const gate = await actor(body.body.vendorId, "receipt");
  if (!gate.ok) return gate.response;
  const saved = await gate.service.rpc("owner_import_receipt", {
    p_actor: gate.user.id,
    p_vendor_id: body.body.vendorId,
    p_idempotency_key: body.body.requestKey,
  });
  if (saved.error) {
    return importJson({ error: "That import could not be opened." }, saved.error.code === "42501" ? 404 : 503);
  }
  if (saved.data?.found !== true) return importJson({ error: "That import could not be opened." }, 404);
  const items = savedPriceItems(saved.data);
  const changed = saved.data.changed;
  if (!items || typeof changed !== "number" || !Number.isInteger(changed) || changed < 0) {
    return importJson({ error: "The save could not be confirmed." }, 503);
  }
  return importJson({ items, changed });
}
