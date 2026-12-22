"use server";

import { chunkIds } from "@/lib/data/id-chunks";
import { dbPublicError } from "@/lib/public-error";
import { takeOwnerSaveSlot } from "@/lib/mail-limit";
import { refreshStallCapabilities, syncStallPublicProfile } from "@/lib/stall-payments";
import { revalidatePath } from "next/cache";
import { revalidatePublishedDirectory } from "@/lib/revalidate-directory";
import { createServiceClient } from "@/lib/supabase/admin";
import { createAuthedServerClient } from "@/lib/supabase/server";
import {
  menuSectionsFromItems,
  moveMenuSectionList,
  parseMenuSectionForm,
  renameMenuSectionList,
  type MenuSectionPayload,
} from "@/lib/menu-sections";
import {
  imageKind,
  isUuid,
  ownedLogoObjectName,
  parseVendorPortal,
  portalListingHref,
  portalSocialHref,
  priceCents,
  type OwnedPortalListing,
  type PortalListing,
  type PortalMarketHit,
  type PortalResult,
} from "@/lib/vendor-portal";
import { projectOwnedMenuItem } from "@/lib/vendor-portal-revisions";
import { mustSetPassword } from "@/lib/password-gate";
import { recordTermsAcceptance, vendorTermsCurrent } from "@/lib/record-terms-acceptance";
import { saleReady, VENDOR_SALES_OPEN } from "@/lib/selling";
const LOGO_BYTES = 5 * 1024 * 1024;
const LOGO_CONTENT: Record<"jpg" | "png" | "webp", string> = {
  jpg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};

function portalError(
  error: { message?: string; code?: string } | null,
  fallback: string,
): PortalResult {
  if (error?.code === "42501") return { error: "That vendor is not yours." };
  return { error: dbPublicError(error, fallback) };
}

async function session() {
  const { supabase, user } = await createAuthedServerClient();
  if (!supabase || !user) return { supabase: null, user: null };
  return { supabase, user };
}

async function loadOwned(
  supabase: NonNullable<Awaited<ReturnType<typeof session>>["supabase"]>,
  id: string,
) {
  const { data, error } = await supabase.rpc("my_vendor_portal");
  if (error) return { listing: null, error };
  return { listing: parseVendorPortal(data).find((row) => row.id === id) ?? null, error: null };
}

async function loadOwnedAlcoholFlags(actorId: string, ids: readonly string[]) {
  const flags = new Map<string, boolean>();
  if (!ids.length) return flags;
  const service = createServiceClient();
  if (!service) return flags;
  // The owner projection combines the stored flag and classification. Only
  // those classified items need an additional read to recover the raw bit.
  await Promise.all(chunkIds(ids).map(async (batch) => {
    try {
      const { data, error } = await service.from("vendor_menus")
        .select("id,contains_alcohol,vendors!inner(claimed_by)")
        .eq("vendors.claimed_by", actorId)
        .in("id", batch);
      if (error) console.error("owner menu alcohol flags", error.code || "read failed");
      for (const row of data ?? []) {
        if (typeof row.id === "string" && typeof row.contains_alcohol === "boolean") {
          flags.set(row.id, row.contains_alcohol);
        }
      }
    } catch {
      console.error("owner menu alcohol flags", "read failed");
    }
  }));
  return flags;
}

function revalidateListing(listing: PortalListing, extra: string[] = []) {
  revalidatePublishedDirectory([
    `/vendors/${listing.slug}`,
    "/vendor",
    `/vendor/${listing.id}`,
    "/products",
    ...listing.stalls.map((stall) => `/markets/${stall.market_slug}`),
    ...extra,
  ]);
}

async function requireOwned(id: string) {
  const { supabase, user } = await session();
  if (!supabase || !user) return { error: "Sign in first." as const, supabase: null, user: null };
  if (mustSetPassword(user.app_metadata)) {
    return { error: "Set a password first." as const, supabase: null, user: null };
  }
  if (!(await takeOwnerSaveSlot(user.id))) {
    return { error: "Wait a bit, then try again." as const, supabase: null, user: null };
  }
  if (!isUuid(id)) return { error: "That vendor is missing." as const, supabase: null, user: null };
  const { data, error } = await supabase.rpc("owns_vendor", { p_id: id });
  if (error || data !== true) {
    return { error: "That vendor is not yours." as const, supabase: null, user: null };
  }
  return { error: null, supabase, user };
}

function text(formData: FormData, name: string) {
  return String(formData.get(name) ?? "");
}

export async function saveOwnedVendor(formData: FormData): Promise<PortalResult> {
  const id = text(formData, "vendor_id");
  const gate = await requireOwned(id);
  if (!gate.supabase) return { error: gate.error };
  const tags = formData
    .getAll("tags")
    .map((value) => String(value))
    .filter(Boolean);
  const website = portalListingHref(text(formData, "website"));
  if (website === "bad") return { error: "That link could not be saved." };
  const instagram = portalSocialHref("instagram", text(formData, "instagram"));
  const tiktok = portalSocialHref("tiktok", text(formData, "tiktok"));
  const facebook = portalSocialHref("facebook", text(formData, "facebook"));
  if (instagram === "bad" || tiktok === "bad" || facebook === "bad") {
    return { error: "That link could not be saved." };
  }
  const hrefs = {
    website: website ?? "",
    instagram: instagram ?? "",
    tiktok: tiktok ?? "",
    facebook: facebook ?? "",
  };
  const { error } = await gate.supabase.rpc("save_owned_vendor", {
    p_id: id,
    p_name: text(formData, "name"),
    p_about: text(formData, "about"),
    p_website: hrefs.website,
    p_instagram: hrefs.instagram,
    p_tiktok: hrefs.tiktok,
    p_facebook: hrefs.facebook,
    p_phone: text(formData, "phone"),
    p_email: text(formData, "email"),
    p_tags: tags,
  });
  if (error) return portalError(error, "Could not save that vendor.");
  const loaded = await loadOwned(gate.supabase, id);
  if (loaded.listing && gate.user) {
    await syncStallPublicProfile({
      vendorId: id,
      userId: gate.user.id,
      displayName: loaded.listing.name,
      supportEmail: loaded.listing.email,
      phone: loaded.listing.phone,
      website: loaded.listing.website,
    });
    revalidateListing(loaded.listing);
  }
  return { error: null, message: "Saved." };
}

export async function acceptCurrentTerms(): Promise<PortalResult> {
  const { user } = await session();
  if (!user) return { error: "Sign in first." };
  const saved = await recordTermsAcceptance(user.id);
  if (saved.error) return { error: saved.error };
  revalidatePath("/vendor", "layout");
  return { error: null, message: "Agreed." };
}

export async function saveOwnedMenuItem(formData: FormData): Promise<PortalResult> {
  const vendorId = text(formData, "vendor_id");
  const gate = await requireOwned(vendorId);
  if (!gate.supabase || !gate.user) return { error: gate.error ?? "Sign in first." };
  const itemId = text(formData, "item_id").trim();
  const cents = priceCents(text(formData, "price"));
  if (cents === "bad") return { error: "That price is not allowed." };
  const forSale = VENDOR_SALES_OPEN && formData.get("for_sale") === "on";
  const offerDelivery = false;
  const offerPickup = VENDOR_SALES_OPEN && formData.get("offer_pickup") === "on";
  const offerPreorder = VENDOR_SALES_OPEN && formData.get("offer_preorder") === "on";
  const terms = VENDOR_SALES_OPEN ? text(formData, "offer_terms") : "";
  if (VENDOR_SALES_OPEN && terms.trim().length > 4000) return { error: "Keep the terms shorter." };
  if (VENDOR_SALES_OPEN && forSale && !(await vendorTermsCurrent(gate.user.id))) {
    return { error: "Agree to the terms on this page first." };
  }
  if (VENDOR_SALES_OPEN) {
    const saleError = saleReady({
      forSale,
      priceCents: cents,
      offers: { delivery: offerDelivery, pickup: offerPickup, preorder: offerPreorder },
    });
    if (saleError) return { error: saleError };
  }
  const dietary = text(formData, "dietary")
    .split(",")
    .map((tag) => tag.trim())
    .filter(Boolean);
  const loaded = await loadOwned(gate.supabase, vendorId);
  const menus = loaded.listing?.menus ?? [];
  const current = menus.find((item) => item.id === itemId);
  const section = parseMenuSectionForm(
    formData,
    menuSectionsFromItems(menus.filter((item) => item.id !== itemId)),
    current ? { name: current.menu_section, order: current.menu_section_order } : null,
  );
  if (!section.ok) return { error: section.error };
  const existingItem = itemId && isUuid(itemId);
  const expectedRevision = text(formData, "expected_revision").trim();
  if (existingItem && !/^[a-f0-9]{32}$/.test(expectedRevision)) {
    return { error: "Reload this item and try again." };
  }
  const { error } = await gate.supabase.rpc(
    "save_owned_menu_item",
    VENDOR_SALES_OPEN
      ? {
          p_vendor_id: vendorId,
          p_item_id: itemId && isUuid(itemId) ? itemId : null,
          p_name: text(formData, "name"),
          p_description: text(formData, "description"),
          p_price_cents: cents,
          p_season: text(formData, "season"),
          p_dietary: dietary,
          p_for_sale: forSale,
          p_offer_delivery: offerDelivery,
          p_offer_pickup: offerPickup,
          p_offer_preorder: offerPreorder,
          p_offer_terms: terms,
          p_menu_section: section.section,
          p_menu_section_order: section.order,
          p_contains_alcohol: formData.get("contains_alcohol") === "on",
          p_expected_revision: expectedRevision,
        }
      : {
          p_vendor_id: vendorId,
          p_item_id: itemId && isUuid(itemId) ? itemId : null,
          p_name: text(formData, "name"),
          p_description: text(formData, "description"),
          p_price_cents: cents,
          p_season: text(formData, "season"),
          p_dietary: dietary,
          p_menu_section: section.section,
          p_menu_section_order: section.order,
          p_expected_revision: expectedRevision,
        },
  );
  if (error) {
    if ((error.message ?? "").includes("This item changed") && itemId && isUuid(itemId)) {
      const again = await loadOwned(gate.supabase, vendorId);
      const row = again.listing?.menus.find((item) => item.id === itemId);
      if (row) {
        const flags = await loadOwnedAlcoholFlags(gate.user.id, row.product_category === "alcohol" ? [row.id] : []);
        const { revision } = projectOwnedMenuItem(row, flags.get(row.id));
        if (!revision) return { error: "Reload this item and try again." };
        return {
          error: "This item changed. The price shown is the current one. Your other edits are still here.",
          conflict: {
            itemId: row.id,
            priceCents: row.price_cents,
            revision,
          },
        };
      }
    }
    return portalError(error, "Could not save that item.");
  }
  const saved = await loadOwned(gate.supabase, vendorId);
  if (saved.listing) revalidateListing(saved.listing);
  return { error: null, message: itemId ? "Saved." : "Added." };
}

async function applyOwnedMenuSections(
  vendorId: string,
  payload: MenuSectionPayload[],
): Promise<PortalResult> {
  const gate = await requireOwned(vendorId);
  if (!gate.supabase) return { error: gate.error };
  const { error } = await gate.supabase.rpc("set_owned_menu_sections", {
    p_vendor_id: vendorId,
    p_sections: payload,
  });
  if (error) return portalError(error, "Could not save those sections.");
  const loaded = await loadOwned(gate.supabase, vendorId);
  if (loaded.listing) revalidateListing(loaded.listing);
  return { error: null, message: "Saved." };
}

export async function renameOwnedMenuSection(formData: FormData): Promise<PortalResult> {
  const vendorId = text(formData, "vendor_id");
  const gate = await requireOwned(vendorId);
  if (!gate.supabase) return { error: gate.error };
  const loaded = await loadOwned(gate.supabase, vendorId);
  if (!loaded.listing) return { error: "That vendor is missing." };
  const next = renameMenuSectionList(
    menuSectionsFromItems(loaded.listing.menus),
    text(formData, "from"),
    text(formData, "name"),
  );
  if (!next.ok) return { error: next.error };
  return applyOwnedMenuSections(vendorId, next.sections);
}

export async function moveOwnedMenuSection(formData: FormData): Promise<PortalResult> {
  const vendorId = text(formData, "vendor_id");
  const gate = await requireOwned(vendorId);
  if (!gate.supabase) return { error: gate.error };
  const loaded = await loadOwned(gate.supabase, vendorId);
  if (!loaded.listing) return { error: "That vendor is missing." };
  const direction = text(formData, "direction");
  if (direction !== "up" && direction !== "down") {
    return { error: "Those sections are not allowed." };
  }
  const next = moveMenuSectionList(
    menuSectionsFromItems(loaded.listing.menus),
    text(formData, "section"),
    direction,
  );
  if (!next.ok) return { error: next.error };
  return applyOwnedMenuSections(vendorId, next.sections);
}

export async function deleteOwnedMenuItem(formData: FormData): Promise<PortalResult> {
  const vendorId = text(formData, "vendor_id");
  const itemId = text(formData, "item_id");
  const gate = await requireOwned(vendorId);
  if (!gate.supabase) return { error: gate.error };
  if (!isUuid(itemId)) return { error: "That item is missing." };
  const { error } = await gate.supabase.rpc("delete_owned_menu_item", {
    p_vendor_id: vendorId,
    p_item_id: itemId,
  });
  if (error) return portalError(error, "Could not remove that item.");
  const loaded = await loadOwned(gate.supabase, vendorId);
  if (loaded.listing) revalidateListing(loaded.listing);
  return { error: null, message: "Removed." };
}

export async function saveOwnedStall(formData: FormData): Promise<PortalResult> {
  const vendorId = text(formData, "vendor_id");
  const marketId = text(formData, "market_id");
  const gate = await requireOwned(vendorId);
  if (!gate.supabase) return { error: gate.error };
  if (!isUuid(marketId)) return { error: "That market is missing." };
  const days = formData
    .getAll("days")
    .map((value) => Number(value))
    .filter((day) => Number.isInteger(day) && day >= 0 && day <= 6);
  if (days.length === 0) return { error: "Pick at least one day the market is open." };
  const { error } = await gate.supabase.rpc("save_owned_stall", {
    p_vendor_id: vendorId,
    p_market_id: marketId,
    p_stall: text(formData, "stall"),
    p_days: days,
  });
  if (error) return portalError(error, "Could not save that market.");
  const loaded = await loadOwned(gate.supabase, vendorId);
  const stall = loaded.listing?.stalls.find((row) => row.market_id === marketId);
  const marketSlug = stall && /^[a-z0-9-]+$/.test(stall.market_slug) ? stall.market_slug : "";
  if (loaded.listing) {
    revalidateListing(loaded.listing, marketSlug ? [`/markets/${marketSlug}`] : []);
  }
  return { error: null, message: "Saved." };
}

export async function deleteOwnedStall(formData: FormData): Promise<PortalResult> {
  const vendorId = text(formData, "vendor_id");
  const marketId = text(formData, "market_id");
  const gate = await requireOwned(vendorId);
  if (!gate.supabase) return { error: gate.error };
  if (!isUuid(marketId)) return { error: "That market is missing." };
  const before = await loadOwned(gate.supabase, vendorId);
  const { error } = await gate.supabase.rpc("delete_owned_stall", {
    p_vendor_id: vendorId,
    p_market_id: marketId,
  });
  if (error) return portalError(error, "Could not remove that market.");
  const loaded = await loadOwned(gate.supabase, vendorId);
  const previous = before.listing?.stalls.find((stall) => stall.market_id === marketId);
  if (loaded.listing) {
    revalidateListing(
      loaded.listing,
      previous ? [`/markets/${previous.market_slug}`] : [],
    );
  }
  return { error: null, message: "Removed." };
}

export async function uploadOwnedLogo(formData: FormData): Promise<PortalResult> {
  const id = text(formData, "vendor_id");
  const gate = await requireOwned(id);
  if (!gate.supabase || !gate.user) return { error: gate.error ?? "Sign in first." };
  const file = formData.get("logo");
  if (!(file instanceof File) || file.size === 0) return { error: "Choose an image." };
  if (file.size > LOGO_BYTES) return { error: "Use an image under 5 MB." };
  const bytes = new Uint8Array(await file.arrayBuffer());
  const kind = imageKind(bytes);
  if (!kind) return { error: "Use a JPEG, PNG, or WebP image." };

  const service = createServiceClient();
  if (!service) return { error: "Could not save that image." };
  const before = await loadOwned(gate.supabase, id);
  const objectName = `vendors/${id}/${crypto.randomUUID()}.${kind}`;
  const { error: uploadError } = await service.storage.from("listing-marks").upload(objectName, bytes, {
    contentType: LOGO_CONTENT[kind],
    cacheControl: "31536000",
    upsert: false,
  });
  if (uploadError) return { error: "Could not save that image." };

  const { data: pub } = service.storage.from("listing-marks").getPublicUrl(objectName);
  const url = pub.publicUrl;
  if (ownedLogoObjectName(id, url) !== objectName) {
    await service.storage.from("listing-marks").remove([objectName]);
    return { error: "Could not save that image." };
  }

  const { data: updated, error } = await service
    .from("vendors")
    .update({ logo_url: url })
    .eq("id", id)
    .eq("claimed_by", gate.user.id)
    .select("id");
  if (error || !updated?.length) {
    await service.storage.from("listing-marks").remove([objectName]);
    return { error: "Could not save that image." };
  }

  const previous = before.listing?.logo_url;
  if (previous) {
    const previousName = ownedLogoObjectName(id, previous);
    if (previousName && previousName !== objectName) {
      await service.storage.from("listing-marks").remove([previousName]);
    }
  }
  if (before.listing) revalidateListing({ ...before.listing, logo_url: url });
  return { error: null, message: "Saved." };
}

export async function clearOwnedLogo(formData: FormData): Promise<PortalResult> {
  const id = text(formData, "vendor_id");
  const gate = await requireOwned(id);
  if (!gate.supabase || !gate.user) return { error: gate.error ?? "Sign in first." };
  const before = await loadOwned(gate.supabase, id);
  const service = createServiceClient();
  if (!service) return { error: "Could not remove that image." };
  const { data: updated, error } = await service
    .from("vendors")
    .update({ logo_url: null })
    .eq("id", id)
    .eq("claimed_by", gate.user.id)
    .select("id");
  if (error || !updated?.length) return { error: "Could not remove that image." };
  const previous = before.listing?.logo_url;
  if (previous) {
    const previousName = ownedLogoObjectName(id, previous);
    if (previousName) await service.storage.from("listing-marks").remove([previousName]);
  }
  if (before.listing) revalidateListing({ ...before.listing, logo_url: null });
  return { error: null, message: "Removed." };
}

export async function searchPortalMarkets(
  query: string,
): Promise<{ error: string | null; markets: PortalMarketHit[] }> {
  const { supabase, user } = await session();
  if (!supabase || !user) return { error: "Sign in first.", markets: [] };
  if (mustSetPassword(user.app_metadata)) return { error: "Set a password first.", markets: [] };
  const { data: owns, error: ownsError } = await supabase.rpc("has_owned_vendor");
  if (ownsError || owns !== true) return { error: "That vendor is not yours.", markets: [] };

  const q = query.trim().slice(0, 80);
  if (q.length < 2) return { error: null, markets: [] };
  const needle = q.replace(/[%_\\]/g, "");
  if (needle.length < 2) return { error: null, markets: [] };

  const service = createServiceClient();
  if (!service) return { error: "Could not search markets.", markets: [] };
  const { data, error } = await service
    .from("markets")
    .select("id, name, slug, city")
    .eq("status", "published")
    .ilike("name", `%${needle}%`)
    .order("name")
    .limit(12);
  if (error) return { error: "Could not search markets.", markets: [] };
  const rows = (data ?? []) as { id: string; name: string; slug: string; city: string }[];
  if (!rows.length) return { error: null, markets: [] };

  const { data: schedules, error: scheduleError } = await service
    .from("market_schedules")
    .select("market_id, weekday, opens_at, closes_at")
    .in(
      "market_id",
      rows.map((row) => row.id),
    );
  if (scheduleError) return { error: "Could not search markets.", markets: [] };

  const byMarket = new Map<string, { weekday: number; opens_at: string; closes_at: string }[]>();
  for (const row of schedules ?? []) {
    const list = byMarket.get(row.market_id) ?? [];
    list.push({
      weekday: row.weekday,
      opens_at: String(row.opens_at).slice(0, 5),
      closes_at: String(row.closes_at).slice(0, 5),
    });
    byMarket.set(row.market_id, list);
  }

  return {
    error: null,
    markets: rows.map((row) => {
      const hours = byMarket.get(row.id) ?? [];
      const openDays = [...new Set(hours.map((hour) => hour.weekday))].sort((a, b) => a - b);
      return {
        id: row.id,
        name: row.name,
        slug: row.slug,
        city: row.city,
        openDays,
        hours,
      };
    }),
  };
}

export async function loadVendorPortal() {
  const { supabase, user } = await session();
  if (!supabase || !user) return { listings: [] as OwnedPortalListing[], signedIn: false };
  const { data, error } = await supabase.rpc("my_vendor_portal");
  if (error) return { listings: [] as OwnedPortalListing[], signedIn: true, error: true as const };
  const parsed = parseVendorPortal(data);
  const flags = await loadOwnedAlcoholFlags(user.id, parsed.flatMap((listing) => (
    listing.menus.filter((item) => item.product_category === "alcohol").map((item) => item.id)
  )));
  const listings: OwnedPortalListing[] = parsed.map((listing) => ({
    ...listing,
    menus: listing.menus.map((item) => projectOwnedMenuItem(item, flags.get(item.id))),
  }));
  for (const listing of listings) {
    if (!listing.selling_approved || !listing.payments_started || listing.card_payments_active) continue;
    try {
      const flags = await refreshStallCapabilities(listing.id);
      if (!flags) continue;
      listing.card_payments_active = flags.cardPaymentsActive;
      listing.payouts_active = flags.payoutsActive;
    } catch (err) {
      console.error("vendor capabilities", err instanceof Error ? err.message : "stripe");
    }
  }
  return { listings, signedIn: true, error: false as const };
}
