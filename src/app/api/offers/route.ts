import { NextResponse } from "next/server";
import { publicOffer } from "@/lib/offer-types";
import { resolveOffers } from "@/lib/offers";
import { hashMailKey, checkMailSlot, clientIp } from "@/lib/mail-limit";
import { createServiceClient } from "@/lib/supabase/admin";
import { isUuid } from "@/lib/vendor-portal";
import { menuItemPhotoUrl } from "@/lib/menu-item-photo-url";

export const dynamic = "force-dynamic";

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export async function GET(request: Request) {
  const url = new URL(request.url);
  const ids = (url.searchParams.get("ids") ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  const market = url.searchParams.get("market");
  const detail = url.searchParams.get("detail") === "1";
  if (ids.length < 1 || ids.length > 48 || ids.some((id) => !isUuid(id))) {
    return NextResponse.json({ error: "Choose between 1 and 48 items." }, { status: 400 });
  }
  if (market && !SLUG.test(market)) {
    return NextResponse.json({ error: "That market is missing." }, { status: 400 });
  }
  if (detail && ids.length !== 1) {
    return NextResponse.json({ error: "Open one item at a time." }, { status: 400 });
  }

  const db = createServiceClient();
  if (!db) return NextResponse.json({ error: "We could not check availability." }, { status: 503 });
  const ip = await clientIp();
  const allowed = await checkMailSlot(db, "offers", [hashMailKey(`offers:${ip}`)]);
  if (allowed === "limited") return NextResponse.json({ error: "Too many checks from this connection." }, { status: 429 });
  if (allowed === "error") return NextResponse.json({ error: "We could not check availability." }, { status: 503 });

  try {
    const resolved = await resolveOffers(ids, { marketSlug: market ?? undefined });
    const offers: Record<string, ReturnType<typeof publicOffer>> = {};
    for (const [id, offer] of resolved) offers[id] = publicOffer(offer);
    if (!detail) {
      return NextResponse.json({ offers }, { headers: { "cache-control": "no-store" } });
    }
    const itemId = ids[0]!;
    const offer = resolved.get(itemId);
    if (!offer) return NextResponse.json({ offers }, { headers: { "cache-control": "no-store" } });
    const marketIds = [...new Set(offer.options.map((option) => offer.marketIds[option.marketSlug]).filter((id): id is string => Boolean(id)))];
    const [menu, marketRows, more] = await Promise.all([
      db.from("published_menus").select("id, description, dietary, offer_terms").eq("id", itemId).maybeSingle(),
      marketIds.length
        ? db.from("published_markets").select("id, slug, address, city").in("id", marketIds)
        : Promise.resolve({ data: [], error: null }),
      db.from("published_menus").select("id, name, image_url").eq("vendor_id", offer.vendorId).eq("can_buy", true).neq("id", itemId).limit(8),
    ]);
    if (menu.error) throw new Error("menu detail could not be read");
    if (marketRows.error) throw new Error("market address could not be read");
    if (more.error) throw new Error("more items could not be read");
    const addresses: Record<string, string | null> = {};
    for (const option of offer.options) {
      if (addresses[option.marketSlug] !== undefined) continue;
      const row = (marketRows.data ?? []).find((item) => item.id === offer.marketIds[option.marketSlug]);
      addresses[option.marketSlug] = [row?.address, row?.city].filter(Boolean).join(", ") || null;
    }
    const candidateIds = (more.data ?? []).flatMap((row) => (typeof row.id === "string" ? [row.id] : []));
    const accepted = candidateIds.length ? await resolveOffers(candidateIds, { marketSlug: market ?? undefined }) : new Map();
    const others = (more.data ?? []).flatMap((row) => {
      if (typeof row.id !== "string" || typeof row.name !== "string" || !accepted.has(row.id)) return [];
      return [{
        itemId: row.id,
        name: row.name,
        imageUrl: menuItemPhotoUrl(typeof row.image_url === "string" ? row.image_url : null, row.id),
      }];
    }).slice(0, 4);
    return NextResponse.json(
      {
        offers,
        detail: {
          description: typeof menu.data?.description === "string" ? menu.data.description : null,
          dietary: Array.isArray(menu.data?.dietary) ? menu.data.dietary : [],
          terms: typeof menu.data?.offer_terms === "string" ? menu.data.offer_terms : null,
          addresses,
          more: others,
        },
      },
      { headers: { "cache-control": "no-store" } },
    );
  } catch {
    return NextResponse.json({ error: "We could not check availability." }, { status: 503 });
  }
}
