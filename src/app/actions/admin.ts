"use server";

import { requireAdmin } from "@/lib/admin";
import { slugify, socialProfileHref } from "@/lib/format";
import { adminMenuPrice, rosterDayChoice, scheduleWeekday } from "@/lib/admin-desk";
import { isUuid, normalizePortalTag, portalListingHref } from "@/lib/vendor-portal";
import {
  labelsFor,
  maintenanceBlockMessage,
  nextUpkeep,
  readOptOuts,
  readUpkeep,
  touchedMarketSections,
  touchedVendorSections,
  type MaintenanceKind,
  type MarketMaintenanceFields,
  type VendorMaintenanceFields,
} from "@/lib/maintenance-sections";
import { portalHours, portalSeason } from "@/lib/market-portal";
import {
  menuSectionsFromItems,
  moveMenuSectionList,
  parseMenuSectionForm,
  renameMenuSectionList,
} from "@/lib/menu-sections";
import { dbPublicError } from "@/lib/public-error";
import { revalidatePublishedDirectory } from "@/lib/revalidate-directory";
import { applyClaimDecision } from "@/lib/claim-approval";
import { sendMarketPortalMail } from "@/lib/market-portal-mail";
import { sendPortalDeclineMail } from "@/lib/portal-application-mail";
import { decidedApplicationHref, deliverPortalDecisionNotice } from "@/lib/portal-decision-notice";
import { sendVendorPortalMail } from "@/lib/vendor-portal-mail";
import type { ClaimTarget } from "@/types/database";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { SupabaseClient } from "@supabase/supabase-js";

function listingSlug(raw: FormDataEntryValue | null, name: string) {
  return slugify(String(raw ?? "").trim()) || slugify(name);
}

function listingStatus(value: FormDataEntryValue | null): "draft" | "published" {
  return value === "published" ? "published" : "draft";
}

function readSocial(
  kind: "instagram" | "tiktok" | "facebook",
  value: FormDataEntryValue | null,
): { error: string } | { href: string | null } {
  const raw = String(value ?? "").trim();
  if (!raw) return { href: null };
  const href = socialProfileHref(kind, raw);
  if (!href) return { error: "That link could not be saved." };
  return { href };
}

export type AdminFormState = { error: string | null };

function loggedDbError(error: { message?: string; code?: string }, fallback: string) {
  console.error("admin", error.message);
  return dbPublicError(error, fallback);
}

function geofenceMetres(value: FormDataEntryValue | null) {
  const n = Number(value || 250);
  return Number.isFinite(n) && n > 0 && n < 100_000 ? Math.round(n) : 250;
}

function coordOrNull(value: FormDataEntryValue | null) {
  const raw = String(value ?? "").trim();
  if (!raw) return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

async function listingPath(
  supabase: SupabaseClient,
  table: "markets" | "vendors",
  id: string,
) {
  const { data } = await supabase.from(table).select("slug").eq("id", id).maybeSingle();
  const slug = typeof data?.slug === "string" ? data.slug : "";
  if (!slug) return null;
  return table === "markets" ? `/markets/${slug}` : `/vendors/${slug}`;
}

function blank(value: unknown) {
  return typeof value === "string" && value !== "" ? value : null;
}

function tagList(value: unknown) {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string");
}

function coord(value: unknown) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

function maintenanceOverride(formData: FormData | undefined) {
  return formData?.get("maintenance_override") === "on";
}

function listedSections(kind: MaintenanceKind, value: FormDataEntryValue | null) {
  if (value == null) return null;
  return readOptOuts(
    kind,
    String(value)
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean),
  );
}

function optOutsFromAdminForm(
  kind: MaintenanceKind,
  formData: FormData,
  current: unknown,
): { error: string } | { value: readonly string[] | undefined } {
  if (!formData.has("upkeep")) return { value: undefined };
  const submitted = readUpkeep(formData.get("upkeep"));
  if (!submitted) return { error: "Choose who keeps this listing current." };
  const loadedField = formData.get("upkeep_loaded");
  const loaded = loadedField == null ? null : readUpkeep(loadedField);
  if (loadedField != null && !loaded) return { error: "Choose who keeps this listing current." };
  const loadedSections = listedSections(kind, formData.get("sections_loaded"));
  const decision = nextUpkeep({
    kind,
    current: readOptOuts(kind, current),
    loaded: loaded == null ? null : { upkeep: loaded, sections: loadedSections ?? [] },
    submitted: {
      upkeep: submitted,
      sections: readOptOuts(kind, formData.getAll("maintenance_opt_outs").map((value) => String(value))),
    },
    override: maintenanceOverride(formData),
  });
  if ("reload" in decision) return { error: "Updates changed after this page opened. Reload this page." };
  if ("keep" in decision) return { value: undefined };
  return { value: [...decision.write] };
}

function vendorFields(row: {
  about?: unknown;
  logo_url?: unknown;
  phone?: unknown;
  email?: unknown;
  website?: unknown;
  instagram?: unknown;
  tiktok?: unknown;
  facebook?: unknown;
  tags?: unknown;
}): VendorMaintenanceFields {
  return {
    about: blank(row.about),
    logo_url: blank(row.logo_url),
    phone: blank(row.phone),
    email: blank(row.email),
    website: blank(row.website),
    instagram: blank(row.instagram),
    tiktok: blank(row.tiktok),
    facebook: blank(row.facebook),
    tags: tagList(row.tags),
  };
}

function marketFields(row: {
  about?: unknown;
  logo_url?: unknown;
  phone?: unknown;
  email?: unknown;
  website?: unknown;
  instagram?: unknown;
  tiktok?: unknown;
  facebook?: unknown;
  tags?: unknown;
  address?: unknown;
  city?: unknown;
  province?: unknown;
  postal_code?: unknown;
  lat?: unknown;
  lng?: unknown;
}): MarketMaintenanceFields {
  return {
    ...vendorFields(row),
    address: blank(row.address),
    city: blank(row.city),
    province: blank(row.province),
    postal_code: blank(row.postal_code),
    lat: coord(row.lat),
    lng: coord(row.lng),
  };
}

async function listingOptOuts(
  supabase: SupabaseClient,
  table: "markets" | "vendors",
  id: string,
): Promise<{ error: string } | { keys: string[] }> {
  const kind: MaintenanceKind = table === "markets" ? "market" : "vendor";
  const { data, error } = await supabase
    .from(table)
    .select("maintenance_opt_outs")
    .eq("id", id)
    .maybeSingle();
  if (error) return { error: loggedDbError(error, "Could not open that listing.") };
  if (!data) return { error: kind === "vendor" ? "That vendor is missing." : "That market is missing." };
  return { keys: readOptOuts(kind, data.maintenance_opt_outs) };
}

function sectionBlock(
  groups: { labels: readonly string[]; noun: "vendor" | "market" }[],
  formData: FormData | undefined,
) {
  if (maintenanceOverride(formData)) return null;
  return maintenanceBlockMessage(groups);
}

function parseReviewStats(formData: FormData) {
  const countRaw = String(formData.get("review_count") ?? "").trim();
  const avgRaw = String(formData.get("rating_avg") ?? "").trim();
  const review_count = countRaw === "" ? 0 : Math.max(0, Math.floor(Number(countRaw)));
  const avg = avgRaw === "" ? Number.NaN : Number(avgRaw);
  return {
    review_count: Number.isFinite(review_count) ? review_count : 0,
    rating_avg:
      Number.isFinite(avg) && avg >= 1 && avg <= 5 ? Math.round(avg * 100) / 100 : null,
  };
}

/** Leave a stored score alone unless the admin changed the fields. */
function reviewStatsForSave(formData: FormData) {
  if (formData.has("rating_avg_loaded")) {
    const sameAvg =
      String(formData.get("rating_avg") ?? "").trim() ===
      String(formData.get("rating_avg_loaded") ?? "").trim();
    const sameCount =
      String(formData.get("review_count") ?? "").trim() ===
      String(formData.get("review_count_loaded") ?? "").trim();
    if (sameAvg && sameCount) return {};
  }
  return parseReviewStats(formData);
}

function clockField(value: FormDataEntryValue | null) {
  const raw = String(value ?? "").trim();
  const match = /^(\d{2}:\d{2})(?::\d{2})?$/.exec(raw);
  return match?.[1] ?? raw;
}

function rosterDays(formData: FormData, open: readonly number[]) {
  return rosterDayChoice(
    formData.getAll("days").map((day) => Number(day)),
    open,
  );
}

export async function saveMarket(
  _prev: AdminFormState | undefined,
  formData: FormData,
): Promise<AdminFormState> {
  const { supabase, error: adminError } = await requireAdmin();
  if (!supabase) return { error: adminError === "supabase" ? "Supabase is not configured yet." : "Admins only." };
  const id = String(formData.get("id") ?? "");
  const name = String(formData.get("name") ?? "").trim();
  if (!name) return { error: "Add a name." };
  const slug = listingSlug(formData.get("slug"), name);
  if (!slug) return { error: "Add a name." };
  const links = vendorLinks(formData);
  if ("error" in links) return links;
  const payload = {
    name,
    slug,
    about: String(formData.get("about") ?? "") || null,
    address: String(formData.get("address") ?? ""),
    city: String(formData.get("city") ?? ""),
    province: String(formData.get("province") ?? ""),
    postal_code: String(formData.get("postal_code") ?? "") || null,
    lat: coordOrNull(formData.get("lat")),
    lng: coordOrNull(formData.get("lng")),
    geofence_radius_m: geofenceMetres(formData.get("geofence_radius_m")),
    website: links.website,
    instagram: links.instagram,
    tiktok: links.tiktok,
    facebook: links.facebook,
    phone: String(formData.get("phone") ?? "") || null,
    email: String(formData.get("email") ?? "") || null,
    logo_url: String(formData.get("logo_url") ?? "").trim() || null,
    tags: String(formData.get("tags") ?? "")
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean),
    status: listingStatus(formData.get("status")),
    featured: formData.get("featured") === "on",
    ...reviewStatsForSave(formData),
  };

  const nextPath = `/markets/${payload.slug}`;
  if (id) {
    const { data: current, error: readError } = await supabase
      .from("markets")
      .select(
        "slug, about, logo_url, phone, email, website, instagram, tiktok, facebook, tags, address, city, province, postal_code, lat, lng, maintenance_opt_outs",
      )
      .eq("id", id)
      .maybeSingle();
    if (readError) return { error: loggedDbError(readError, "Could not save that market.") };
    if (!current) return { error: "That market is missing." };
    const blocked = labelsFor(
      "market",
      touchedMarketSections(marketFields(current), marketFields(payload)).filter((key) =>
        readOptOuts("market", current.maintenance_opt_outs).includes(key),
      ),
    );
    const blockedMessage = sectionBlock([{ labels: blocked, noun: "market" }], formData);
    if (blockedMessage) return { error: blockedMessage };
    const nextOptOuts = optOutsFromAdminForm("market", formData, current.maintenance_opt_outs);
    if ("error" in nextOptOuts) return nextOptOuts;
    const update = nextOptOuts.value === undefined ? payload : { ...payload, maintenance_opt_outs: nextOptOuts.value };
    const previous = current.slug ? `/markets/${current.slug}` : null;
    const { error } = await supabase.from("markets").update(update).eq("id", id);
    if (error) return { error: vendorSaveError(error, "Could not save that market.") };
    revalidatePublishedDirectory(previous && previous !== nextPath ? [nextPath, previous] : [nextPath]);
  } else {
    const { error } = await supabase.from("markets").insert(payload);
    if (error) return { error: vendorSaveError(error, "Could not save that market.") };
    revalidatePublishedDirectory([nextPath]);
  }
  revalidatePath("/admin");
  revalidatePath("/admin/markets");
  revalidatePath("/admin/updates");
  redirect("/admin/markets");
}

export async function deleteMarket(id: string): Promise<AdminFormState> {
  const { supabase } = await requireAdmin();
  if (!supabase) return { error: "Supabase is not configured yet." };
  const path = await listingPath(supabase, "markets", id);
  const { error } = await supabase.from("markets").delete().eq("id", id);
  if (error) return { error: loggedDbError(error, "Could not delete that market.") };
  revalidatePublishedDirectory(path ? [path] : []);
  revalidatePath("/admin");
  revalidatePath("/admin/markets");
  redirect("/admin/markets");
}

function vendorSaveError(error: { message?: string; code?: string }, fallback: string) {
  if (error.code === "23505") return "That slug is already in use.";
  return loggedDbError(error, fallback);
}

function vendorLinks(formData: FormData): { error: string } | {
  website: string | null;
  instagram: string | null;
  tiktok: string | null;
  facebook: string | null;
} {
  const website = portalListingHref(String(formData.get("website") ?? ""));
  if (website === "bad") return { error: "That link could not be saved." };
  const instagram = readSocial("instagram", formData.get("instagram"));
  if ("error" in instagram) return instagram;
  const tiktok = readSocial("tiktok", formData.get("tiktok"));
  if ("error" in tiktok) return tiktok;
  const facebook = readSocial("facebook", formData.get("facebook"));
  if ("error" in facebook) return facebook;
  return { website, instagram: instagram.href, tiktok: tiktok.href, facebook: facebook.href };
}

export async function saveVendor(
  _prev: AdminFormState | undefined,
  formData: FormData,
): Promise<AdminFormState> {
  const { supabase } = await requireAdmin();
  if (!supabase) return { error: "Supabase is not configured yet." };
  const id = String(formData.get("id") ?? "");
  const name = String(formData.get("name") ?? "").trim();
  if (!name) return { error: "Add a name." };
  const slug = listingSlug(formData.get("slug"), name);
  if (!slug) return { error: "Add a name." };
  const links = vendorLinks(formData);
  if ("error" in links) return links;
  const payload = {
    name,
    slug,
    about: String(formData.get("about") ?? "") || null,
    website: links.website,
    instagram: links.instagram,
    tiktok: links.tiktok,
    facebook: links.facebook,
    phone: String(formData.get("phone") ?? "") || null,
    email: String(formData.get("email") ?? "").trim() || null,
    logo_url: String(formData.get("logo_url") ?? "").trim() || null,
    tags: String(formData.get("tags") ?? "")
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean),
    status: listingStatus(formData.get("status")),
    ...reviewStatsForSave(formData),
  };
  const nextPath = `/vendors/${payload.slug}`;
  if (id) {
    const { data: current, error: readError } = await supabase
      .from("vendors")
      .select(
        "slug, about, logo_url, phone, email, website, instagram, tiktok, facebook, tags, maintenance_opt_outs",
      )
      .eq("id", id)
      .maybeSingle();
    if (readError) return { error: loggedDbError(readError, "Could not save that vendor.") };
    if (!current) return { error: "That vendor is missing." };
    const blocked = labelsFor(
      "vendor",
      touchedVendorSections(vendorFields(current), vendorFields(payload)).filter((key) =>
        readOptOuts("vendor", current.maintenance_opt_outs).includes(key),
      ),
    );
    const blockedMessage = sectionBlock([{ labels: blocked, noun: "vendor" }], formData);
    if (blockedMessage) return { error: blockedMessage };
    const nextOptOuts = optOutsFromAdminForm("vendor", formData, current.maintenance_opt_outs);
    if ("error" in nextOptOuts) return nextOptOuts;
    const update = nextOptOuts.value === undefined ? payload : { ...payload, maintenance_opt_outs: nextOptOuts.value };
    const previous = current.slug ? `/vendors/${current.slug}` : null;
    const { error } = await supabase.from("vendors").update(update).eq("id", id);
    if (error) return { error: vendorSaveError(error, "Could not save that vendor.") };
    revalidatePublishedDirectory(previous && previous !== nextPath ? [nextPath, previous] : [nextPath]);
  } else {
    const { error } = await supabase.from("vendors").insert(payload);
    if (error) return { error: vendorSaveError(error, "Could not save that vendor.") };
    revalidatePublishedDirectory([nextPath]);
  }
  revalidatePath("/admin/vendors");
  revalidatePath("/admin/updates");
  redirect("/admin/vendors");
}

export async function deleteVendor(id: string): Promise<AdminFormState> {
  const { supabase } = await requireAdmin();
  if (!supabase) return { error: "Supabase is not configured yet." };
  const path = await listingPath(supabase, "vendors", id);
  const { error } = await supabase.from("vendors").delete().eq("id", id);
  if (error) return { error: loggedDbError(error, "Could not delete that vendor.") };
  revalidatePublishedDirectory(path ? [path] : []);
  revalidatePath("/admin");
  revalidatePath("/admin/vendors");
  redirect("/admin/vendors");
}

async function hoursLeftAlone(supabase: SupabaseClient, marketId: string, formData: FormData) {
  const opted = await listingOptOuts(supabase, "markets", marketId);
  if ("error" in opted) return opted.error;
  if (!opted.keys.includes("hours")) return null;
  return sectionBlock([{ labels: labelsFor("market", ["hours"]), noun: "market" }], formData);
}

export async function saveSchedule(
  _prev: AdminFormState | undefined,
  formData: FormData,
): Promise<AdminFormState> {
  const { supabase } = await requireAdmin();
  if (!supabase) return { error: "Supabase is not configured yet." };
  const market_id = String(formData.get("market_id") ?? "");
  if (!isUuid(market_id)) return { error: "That market is missing." };
  const blocked = await hoursLeftAlone(supabase, market_id, formData);
  if (blocked) return { error: blocked };
  const weekday = scheduleWeekday(String(formData.get("weekday") ?? ""));
  if (weekday == null) return { error: "Pick a day." };
  const season = portalSeason(
    String(formData.get("season_start") ?? ""),
    String(formData.get("season_end") ?? ""),
  );
  if (season === "bad") return { error: "That season is not allowed." };
  const hours = portalHours(clockField(formData.get("opens_at")), clockField(formData.get("closes_at")));
  if (hours === "bad") return { error: "Those hours are not allowed." };
  const { error } = await supabase.from("market_schedules").insert({
    market_id,
    weekday,
    opens_at: hours.opens,
    closes_at: hours.closes,
    season_start: season.start || null,
    season_end: season.end || null,
    notes: String(formData.get("notes") ?? "") || null,
  });
  if (error) return { error: loggedDbError(error, "Could not save that schedule.") };
  const path = await listingPath(supabase, "markets", market_id);
  revalidatePublishedDirectory(path ? [path] : []);
  revalidatePath(`/admin/markets/${market_id}`);
  return { error: null };
}

export async function saveMarketDateOverride(
  _prev: AdminFormState | undefined,
  formData: FormData,
): Promise<AdminFormState> {
  const { supabase } = await requireAdmin();
  if (!supabase) return { error: "Supabase is not configured yet." };
  const market_id = String(formData.get("market_id") ?? "");
  const on_date = String(formData.get("on_date") ?? "");
  const closed = String(formData.get("closed") ?? "") === "1";
  const opens_at = String(formData.get("opens_at") ?? "").trim();
  const closes_at = String(formData.get("closes_at") ?? "").trim();
  const note = String(formData.get("note") ?? "").trim();
  if (!isUuid(market_id)) return { error: "That market is missing." };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(on_date)) return { error: "Pick a date." };
  if (note.length > 200) return { error: "That note is too long." };
  if (!closed && (!/^\d{2}:\d{2}$/.test(opens_at) || !/^\d{2}:\d{2}$/.test(closes_at) || opens_at >= closes_at)) {
    return { error: "Special hours need an opening time before the closing time." };
  }
  const { error } = await supabase.from("market_date_overrides").upsert({
    market_id,
    on_date,
    closed,
    opens_at: closed ? null : opens_at,
    closes_at: closed ? null : closes_at,
    note: note || null,
    updated_at: new Date().toISOString(),
  });
  if (error) return { error: loggedDbError(error, "Could not save that date.") };
  const path = await listingPath(supabase, "markets", market_id);
  revalidatePublishedDirectory(path ? [path] : []);
  revalidatePath(`/admin/markets/${market_id}`);
  return { error: null };
}

export async function deleteMarketDateOverride(
  _prev: AdminFormState | undefined,
  formData: FormData,
): Promise<AdminFormState> {
  const { supabase } = await requireAdmin();
  if (!supabase) return { error: "Supabase is not configured yet." };
  const market_id = String(formData.get("market_id") ?? "");
  const on_date = String(formData.get("on_date") ?? "");
  if (!isUuid(market_id) || !/^\d{4}-\d{2}-\d{2}$/.test(on_date)) return { error: "That date is missing." };
  const { error } = await supabase.from("market_date_overrides").delete().eq("market_id", market_id).eq("on_date", on_date);
  if (error) return { error: loggedDbError(error, "Could not remove that date.") };
  const path = await listingPath(supabase, "markets", market_id);
  revalidatePublishedDirectory(path ? [path] : []);
  revalidatePath(`/admin/markets/${market_id}`);
  return { error: null };
}

export async function deleteSchedule(
  _prev: AdminFormState | undefined,
  formData: FormData,
): Promise<AdminFormState> {
  const { supabase } = await requireAdmin();
  if (!supabase) return { error: "Supabase is not configured yet." };
  const marketId = String(formData.get("market_id") ?? "");
  const id = String(formData.get("schedule_id") ?? "");
  if (!isUuid(marketId) || !isUuid(id)) return { error: "Could not delete that schedule." };
  const blocked = await hoursLeftAlone(supabase, marketId, formData);
  if (blocked) return { error: blocked };
  const { data, error } = await supabase
    .from("market_schedules")
    .delete()
    .eq("id", id)
    .eq("market_id", marketId)
    .select("id");
  if (error) return { error: loggedDbError(error, "Could not delete that schedule.") };
  if (!data?.length) return { error: "Could not delete that schedule." };
  const path = await listingPath(supabase, "markets", marketId);
  revalidatePublishedDirectory(path ? [path] : []);
  revalidatePath(`/admin/markets/${marketId}`);
  return { error: null };
}

function rosterIds(formData: FormData): { error: string } | { marketId: string; vendorId: string } {
  const marketId = String(formData.get("market_id") ?? "");
  const vendorId = String(formData.get("vendor_id") ?? "");
  if (!isUuid(marketId)) return { error: "That market is missing." };
  if (!isUuid(vendorId)) return { error: "That vendor is missing." };
  return { marketId, vendorId };
}

async function rosterBlock(supabase: SupabaseClient, marketId: string, vendorId: string, formData: FormData) {
  const [marketOpt, vendorOpt] = await Promise.all([
    listingOptOuts(supabase, "markets", marketId),
    listingOptOuts(supabase, "vendors", vendorId),
  ]);
  if ("error" in marketOpt) return marketOpt.error;
  if ("error" in vendorOpt) return vendorOpt.error;
  return sectionBlock(
    [
      ...(vendorOpt.keys.includes("halls")
        ? [{ labels: labelsFor("vendor", ["halls"]), noun: "vendor" as const }]
        : []),
      ...(marketOpt.keys.includes("roster")
        ? [{ labels: labelsFor("market", ["roster"]), noun: "market" as const }]
        : []),
    ],
    formData,
  );
}

async function revalidateRoster(supabase: SupabaseClient, marketId: string, vendorId: string) {
  const [marketPath, vendorPath] = await Promise.all([
    listingPath(supabase, "markets", marketId),
    listingPath(supabase, "vendors", vendorId),
  ]);
  revalidatePublishedDirectory([marketPath, vendorPath].filter((path): path is string => Boolean(path)));
  revalidatePath(`/admin/markets/${marketId}`);
}

export async function linkVendorToMarket(
  _prev: AdminFormState | undefined,
  formData: FormData,
): Promise<AdminFormState> {
  const { supabase } = await requireAdmin();
  if (!supabase) return { error: "Supabase is not configured yet." };
  const ids = rosterIds(formData);
  if ("error" in ids) return ids;
  const blocked = await rosterBlock(supabase, ids.marketId, ids.vendorId, formData);
  if (blocked) return { error: blocked };
  const stall = String(formData.get("stall") ?? "").trim();
  if (stall.length > 80) return { error: "Keep the vendor label shorter." };
  const { data: hours, error: hoursError } = await supabase
    .from("market_schedules")
    .select("weekday")
    .eq("market_id", ids.marketId);
  if (hoursError) return { error: loggedDbError(hoursError, "Could not link that vendor.") };
  const open = [
    ...new Set(
      (hours ?? [])
        .map((row) => Number(row.weekday))
        .filter((day) => Number.isInteger(day) && day >= 0 && day <= 6),
    ),
  ];
  const days = rosterDays(formData, open);
  if ("error" in days) return days;
  const { error } = await supabase.from("market_vendors").insert({
    market_id: ids.marketId,
    vendor_id: ids.vendorId,
    stall: stall || null,
    days: days.days,
  });
  if (error?.code === "23505") return { error: "That vendor is already at this market." };
  if (error) return { error: loggedDbError(error, "Could not link that vendor.") };
  await revalidateRoster(supabase, ids.marketId, ids.vendorId);
  return { error: null };
}

export async function unlinkVendorFromMarket(
  _prev: AdminFormState | undefined,
  formData: FormData,
): Promise<AdminFormState> {
  const { supabase } = await requireAdmin();
  if (!supabase) return { error: "Supabase is not configured yet." };
  const ids = rosterIds(formData);
  if ("error" in ids) return ids;
  const blocked = await rosterBlock(supabase, ids.marketId, ids.vendorId, formData);
  if (blocked) return { error: blocked };
  const { data, error } = await supabase
    .from("market_vendors")
    .delete()
    .eq("market_id", ids.marketId)
    .eq("vendor_id", ids.vendorId)
    .select("vendor_id");
  if (error) return { error: loggedDbError(error, "Could not unlink that vendor.") };
  if (!data?.length) return { error: "That vendor is not on this market." };
  await revalidateRoster(supabase, ids.marketId, ids.vendorId);
  return { error: null };
}

const MENU_ITEM_CAP = 80;
const MENU_NAME_MAX = 160;
const MENU_DESCRIPTION_MAX = 2000;
const MENU_SEASON_MAX = 120;
const MENU_DIETARY_CAP = 12;

type MenuSectionRow = {
  id: string;
  menu_section: string | null;
  menu_section_order: number | null;
};

async function vendorMenuSectionRows(
  supabase: SupabaseClient,
  vendorId: string,
): Promise<{ error: string } | { rows: MenuSectionRow[] }> {
  const { data, error } = await supabase
    .from("vendor_menus")
    .select("id, menu_section, menu_section_order")
    .eq("vendor_id", vendorId);
  if (error) return { error: loggedDbError(error, "Could not open that menu.") };
  return { rows: (data ?? []) as MenuSectionRow[] };
}

async function refreshVendorMenu(supabase: SupabaseClient, vendorId: string) {
  const path = await listingPath(supabase, "vendors", vendorId);
  revalidatePublishedDirectory(path ? [path] : []);
  revalidatePath(`/admin/vendors/${vendorId}`);
}

function menuDraft(formData: FormData): { error: string } | {
  name: string;
  description: string | null;
  price_cents: number | null;
  season: string | null;
  dietary: string[];
} {
  const name = String(formData.get("name") ?? "").trim();
  if (name.length < 1 || name.length > MENU_NAME_MAX) return { error: "Add an item name." };
  const description = String(formData.get("description") ?? "").trim();
  if (description.length > MENU_DESCRIPTION_MAX) return { error: "Keep the description shorter." };
  const price = adminMenuPrice(String(formData.get("price_cents") ?? ""));
  if ("error" in price) return price;
  const season = String(formData.get("season") ?? "").trim();
  if (season.length > MENU_SEASON_MAX) return { error: "Keep the season shorter." };
  const dietary: string[] = [];
  for (const part of String(formData.get("dietary") ?? "").split(",")) {
    if (!part.trim()) continue;
    const tag = normalizePortalTag(part);
    if (!tag) return { error: "That tag is not allowed." };
    if (!dietary.includes(tag)) dietary.push(tag);
    if (dietary.length > MENU_DIETARY_CAP) return { error: "Too many tags." };
  }
  return {
    name,
    description: description || null,
    price_cents: price.cents,
    season: season || null,
    dietary,
  };
}

async function menuOptOut(supabase: SupabaseClient, vendorId: string, formData: FormData) {
  const opted = await listingOptOuts(supabase, "vendors", vendorId);
  if ("error" in opted) return opted.error;
  if (!opted.keys.includes("menu")) return null;
  return sectionBlock([{ labels: labelsFor("vendor", ["menu"]), noun: "vendor" }], formData);
}

export async function saveMenuItem(
  _prev: AdminFormState | undefined,
  formData: FormData,
): Promise<AdminFormState> {
  const { supabase } = await requireAdmin();
  if (!supabase) return { error: "Supabase is not configured yet." };
  const vendor_id = String(formData.get("vendor_id") ?? "");
  if (!isUuid(vendor_id)) return { error: "That vendor is missing." };
  const blocked = await menuOptOut(supabase, vendor_id, formData);
  if (blocked) return { error: blocked };
  const loaded = await vendorMenuSectionRows(supabase, vendor_id);
  if ("error" in loaded) return loaded;
  if (loaded.rows.length >= MENU_ITEM_CAP) return { error: "The menu is full." };
  const section = parseMenuSectionForm(formData, menuSectionsFromItems(loaded.rows));
  if (!section.ok) return { error: section.error };
  const draft = menuDraft(formData);
  if ("error" in draft) return draft;
  const { error } = await supabase.from("vendor_menus").insert({
    vendor_id,
    name: draft.name,
    description: draft.description,
    price_cents: draft.price_cents,
    season: draft.season,
    dietary: draft.dietary,
    menu_section: section.section,
    menu_section_order: section.order,
  });
  if (error) return { error: loggedDbError(error, "Could not save that menu item.") };
  await refreshVendorMenu(supabase, vendor_id);
  return { error: null };
}

export async function assignMenuItemSection(
  _prev: AdminFormState | undefined,
  formData: FormData,
): Promise<AdminFormState> {
  const { supabase } = await requireAdmin();
  if (!supabase) return { error: "Supabase is not configured yet." };
  const vendor_id = String(formData.get("vendor_id") ?? "");
  const item_id = String(formData.get("item_id") ?? "");
  if (!isUuid(vendor_id) || !isUuid(item_id)) return { error: "That item is missing." };
  const blocked = await menuOptOut(supabase, vendor_id, formData);
  if (blocked) return { error: blocked };
  const loaded = await vendorMenuSectionRows(supabase, vendor_id);
  if ("error" in loaded) return loaded;
  const current = loaded.rows.find((row) => row.id === item_id);
  const section = parseMenuSectionForm(
    formData,
    menuSectionsFromItems(loaded.rows.filter((row) => row.id !== item_id)),
    current ? { name: current.menu_section, order: current.menu_section_order } : null,
  );
  if (!section.ok) return { error: section.error };
  const { data, error } = await supabase
    .from("vendor_menus")
    .update({
      menu_section: section.section,
      menu_section_order: section.order,
    })
    .eq("id", item_id)
    .eq("vendor_id", vendor_id)
    .select("id");
  if (error) return { error: loggedDbError(error, "Could not save that menu item.") };
  if (!data?.length) return { error: "That item is missing." };
  await refreshVendorMenu(supabase, vendor_id);
  return { error: null };
}

async function applyAdminMenuSections(
  formData: FormData,
  vendorId: string,
): Promise<{ error: string } | { supabase: SupabaseClient }> {
  const { supabase } = await requireAdmin();
  if (!supabase) return { error: "Supabase is not configured yet." };
  if (!isUuid(vendorId)) return { error: "That vendor is missing." };
  const blocked = await menuOptOut(supabase, vendorId, formData);
  if (blocked) return { error: blocked };
  return { supabase };
}

export async function renameMenuSection(
  _prev: AdminFormState | undefined,
  formData: FormData,
): Promise<AdminFormState> {
  const vendorId = String(formData.get("vendor_id") ?? "");
  const ready = await applyAdminMenuSections(formData, vendorId);
  if ("error" in ready) return ready;
  const loaded = await vendorMenuSectionRows(ready.supabase, vendorId);
  if ("error" in loaded) return loaded;
  const next = renameMenuSectionList(
    menuSectionsFromItems(loaded.rows),
    String(formData.get("from") ?? ""),
    String(formData.get("name") ?? ""),
  );
  if (!next.ok) return { error: next.error };
  const { error } = await ready.supabase.rpc("set_menu_sections", {
    p_vendor_id: vendorId,
    p_sections: next.sections,
  });
  if (error) return { error: loggedDbError(error, "Could not save those sections.") };
  await refreshVendorMenu(ready.supabase, vendorId);
  return { error: null };
}

export async function moveMenuSection(
  _prev: AdminFormState | undefined,
  formData: FormData,
): Promise<AdminFormState> {
  const vendorId = String(formData.get("vendor_id") ?? "");
  const ready = await applyAdminMenuSections(formData, vendorId);
  if ("error" in ready) return ready;
  const direction = String(formData.get("direction") ?? "");
  if (direction !== "up" && direction !== "down") return { error: "Those sections are not allowed." };
  const loaded = await vendorMenuSectionRows(ready.supabase, vendorId);
  if ("error" in loaded) return loaded;
  const next = moveMenuSectionList(
    menuSectionsFromItems(loaded.rows),
    String(formData.get("section") ?? ""),
    direction,
  );
  if (!next.ok) return { error: next.error };
  const { error } = await ready.supabase.rpc("set_menu_sections", {
    p_vendor_id: vendorId,
    p_sections: next.sections,
  });
  if (error) return { error: loggedDbError(error, "Could not save those sections.") };
  await refreshVendorMenu(ready.supabase, vendorId);
  return { error: null };
}

export async function deleteMenuItem(
  _prev: AdminFormState | undefined,
  formData: FormData,
): Promise<AdminFormState> {
  const { supabase } = await requireAdmin();
  if (!supabase) return { error: "Supabase is not configured yet." };
  const vendorId = String(formData.get("vendor_id") ?? "");
  const id = String(formData.get("item_id") ?? "");
  if (!isUuid(vendorId) || !isUuid(id)) return { error: "That item is missing." };
  const blocked = await menuOptOut(supabase, vendorId, formData);
  if (blocked) return { error: blocked };
  const { error } = await supabase.from("vendor_menus").delete().eq("id", id).eq("vendor_id", vendorId);
  if (error) return { error: loggedDbError(error, "Could not delete that menu item.") };
  const path = await listingPath(supabase, "vendors", vendorId);
  revalidatePublishedDirectory(path ? [path] : []);
  revalidatePath(`/admin/vendors/${vendorId}`);
  return { error: null };
}

const OWNER_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const APPLICATION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function vendorAssignmentError(error: { code?: string; message?: string } | null, fallback: string) {
  if (error?.code === "P0001") {
    if (error.message === "No account uses that email") {
      return "No account uses that email. They need to sign up at /vendor first.";
    }
    if (error.message === "That account profile is missing") {
      return "That account is missing its profile. Ask them to sign in and check their account before trying again.";
    }
    if (error.message === "This request did not name a stall") {
      return "This request did not name a vendor.";
    }
  }
  return dbPublicError(error, fallback);
}

export async function assignVendorOwner(
  _prev: { error: string | null; message?: string } | undefined,
  formData: FormData,
): Promise<{ error: string | null; message?: string }> {
  const { supabase } = await requireAdmin();
  if (!supabase) return { error: "Supabase is not configured yet." };
  const vendorId = String(formData.get("vendor_id") ?? "");
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  if (!APPLICATION_ID.test(vendorId)) return { error: "That vendor is missing." };
  if (!OWNER_EMAIL.test(email) || email.length > 120) {
    return { error: "Add the email on their account." };
  }
  const { data: slug, error } = await supabase.rpc("assign_vendor_owner", {
    p_vendor_id: vendorId,
    p_email: email,
  });
  if (error || typeof slug !== "string") {
    return { error: vendorAssignmentError(error, "Could not give them this vendor.") };
  }

  revalidateVendorAssignment(vendorId, slug);
  const { data: row } = await supabase.from("vendors").select("selling_approved").eq("id", vendorId).maybeSingle();
  const selling = row?.selling_approved === true ? " Selling is on." : "";
  const mailed = await sendVendorPortalMail(email, undefined, vendorId, "assignment");
  if (!mailed.sent) {
    return {
      error: `They can edit this vendor.${selling} The email did not send. Submit the same email again to resend the link without changing selling.`,
    };
  }
  return { error: null, message: `They can edit this vendor.${selling} We emailed the portal link.` };
}

export async function assignMarketOwner(
  _prev: { error: string | null; message?: string } | undefined,
  formData: FormData,
): Promise<{ error: string | null; message?: string }> {
  const { supabase } = await requireAdmin();
  if (!supabase) return { error: "Supabase is not configured yet." };
  const marketId = String(formData.get("market_id") ?? "");
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  if (!marketId) return { error: "That market is missing." };
  if (!OWNER_EMAIL.test(email) || email.length > 120) {
    return { error: "Add the email on their account." };
  }
  const { data: market, error: marketError } = await supabase
    .from("markets")
    .select("id, slug, claimed_by, status")
    .eq("id", marketId)
    .maybeSingle();
  if (marketError) return { error: dbPublicError(marketError, "Could not open that market.") };
  if (!market) return { error: "That market is missing." };
  if (market.status !== "published") return { error: "That listing is not published." };

  const { data: userId, error: lookupError } = await supabase.rpc("auth_user_id_for_email", {
    p_email: email,
  });
  if (lookupError) return { error: "Could not look up that account." };
  if (!userId) {
    return { error: "No account uses that email. They need to sign up at /market first." };
  }
  if (market.claimed_by && market.claimed_by !== userId) {
    return { error: "Someone else already runs this market." };
  }

  if (market.claimed_by !== userId) {
    const { data: updated, error: claimError } = await supabase
      .from("markets")
      .update({ claimed_by: userId })
      .eq("id", marketId)
      .is("claimed_by", null)
      .select("id");
    if (claimError) return { error: dbPublicError(claimError, "Could not give them this market.") };
    if (!updated?.length) return { error: "Someone else already runs this market." };
  }

  revalidatePublishedDirectory([`/markets/${market.slug}`, "/market"]);
  revalidatePath(`/admin/markets/${marketId}`);
  const closed = await closePendingApplication(supabase, userId, "market", marketId);
  revalidatePath("/admin/applications");
  revalidatePath("/account");
  if (closed) return { error: closed };
  const mailed = await sendMarketPortalMail(email, undefined, marketId, "assignment");
  if (!mailed.sent) {
    return { error: "They can edit this market. The email did not send." };
  }
  return { error: null, message: "They can edit this market. We emailed the portal link." };
}

export async function decideClaim(
  id: string,
  status: "approved" | "rejected",
  note?: string,
): Promise<{ error: string | null }> {
  const { supabase } = await requireAdmin();
  if (!supabase) return { error: "Supabase is not configured yet." };
  const result = await applyClaimDecision(supabase, { id, status, note }, (email, password, kind, targetId) =>
    kind === "market" ? sendMarketPortalMail(email, password, targetId) : sendVendorPortalMail(email, password, targetId),
  );
  if (result.committed) {
    revalidatePublishedDirectory(result.paths);
    if (result.vendorId) revalidatePath(`/admin/vendors/${result.vendorId}`);
    if (result.marketId) revalidatePath(`/admin/markets/${result.marketId}`);
    revalidatePath("/market");
    revalidatePath("/vendor");
    revalidatePath("/admin/applications");
  }
  if (result.mailFailed) {
    const params = new URLSearchParams({
      sent: "0",
      password: result.mailFailed.password,
    });
    if (result.mailFailed.vendorId) params.set("vendor", result.mailFailed.vendorId);
    if (result.mailFailed.marketId) params.set("market", result.mailFailed.marketId);
    redirect(`/admin/applications?${params}`);
  }
  return { error: result.error };
}

async function closePendingApplication(
  supabase: SupabaseClient,
  userId: string,
  kind: ClaimTarget,
  targetId: string,
) {
  const { error } = await supabase
    .from("portal_applications")
    .update({ status: "approved", assigned_target_id: targetId })
    .eq("user_id", userId)
    .eq("kind", kind)
    .eq("status", "pending");
  if (!error) return null;
  console.error("admin.closeApplication", error.message);
  return "They can edit this market. The account request did not close. Submit the same email again.";
}

export type ApplicationDecision = {
  error: string | null;
  message?: string;
  matches?: { id: string; name: string; slug: string; status: string }[];
};

function revalidateVendorAssignment(vendorId: string, slug: string | null) {
  const paths = slug ? [`/vendors/${slug}`, "/vendor"] : ["/vendor"];
  revalidatePublishedDirectory(paths);
  revalidatePath(`/admin/vendors/${vendorId}`);
  revalidatePath(`/vendor/${vendorId}`);
  revalidatePath("/admin/applications");
  revalidatePath("/account");
}

async function notifyApplication(
  supabase: SupabaseClient,
  kind: ClaimTarget,
  userId: string,
  targetId: string | null,
) {
  return deliverPortalDecisionNotice(
    async () => (await supabase.auth.admin.getUserById(userId)).data.user?.email,
    (email) => !targetId
      ? sendPortalDeclineMail(email, kind)
      : kind === "vendor"
        ? sendVendorPortalMail(email, undefined, targetId)
        : sendMarketPortalMail(email, undefined, targetId),
  );
}

export async function decideApplication(
  prev: ApplicationDecision | undefined,
  formData: FormData,
): Promise<ApplicationDecision> {
  const { supabase } = await requireAdmin();
  if (!supabase) return { error: "Supabase is not configured yet." };
  const id = String(formData.get("application_id") ?? "").toLowerCase();
  if (!APPLICATION_ID.test(id)) return { error: "That request is missing." };
  const intent = String(formData.get("intent") ?? "");
  const { data: app, error: appError } = await supabase
    .from("portal_applications")
    .select("id, user_id, kind, status, assigned_target_id")
    .eq("id", id)
    .maybeSingle();
  if (appError) return { error: dbPublicError(appError, "Could not open that request.") };
  if (!app || (app.kind !== "vendor" && app.kind !== "market")) {
    return { error: "That request is missing." };
  }
  const kind = app.kind as ClaimTarget;

  if (intent === "find") {
    const q = String(formData.get("q") ?? "")
      .trim()
      .replace(/[%_\\,]/g, "")
      .slice(0, 80);
    if (q.length < 2) return { error: "Type more of the name." };
    const table = kind === "vendor" ? "vendors" : "markets";
    const { data, error } = await supabase
      .from(table)
      .select("id, name, slug, status")
      .ilike("name", `%${q}%`)
      .order("name")
      .limit(15);
    if (error) return { error: dbPublicError(error, "Could not search listings.") };
    const matches = (data ?? []).flatMap((row) => {
      if (!row.id || !row.name || !row.slug) return [];
      return [{ id: row.id, name: row.name, slug: row.slug, status: row.status ?? "draft" }];
    });
    if (!matches.length) return { error: "No listings match that name.", matches: [] };
    return { error: null, matches };
  }

  const targetId = String(formData.get("target_id") ?? "");
  const existingVendorRetry = kind === "vendor" && app.status === "approved" && app.assigned_target_id &&
    (intent === "create" || (intent === "assign" && targetId.toLowerCase() === app.assigned_target_id));
  if (intent === "notify" || existingVendorRetry) {
    if (app.status === "approved" && app.assigned_target_id) {
      const { data: listing, error } = await supabase
        .from(kind === "vendor" ? "vendors" : "markets")
        .select("claimed_by")
        .eq("id", app.assigned_target_id)
        .maybeSingle();
      if (error) return { error: dbPublicError(error, "Could not check the current listing owner.") };
      if (listing?.claimed_by !== app.user_id) return { error: "That account no longer runs this listing." };
    } else if (app.status === "rejected") {
      const { data: latest, error } = await supabase.from("portal_applications").select("id")
        .eq("user_id", app.user_id).eq("kind", kind).order("created_at", { ascending: false }).limit(1).maybeSingle();
      if (error) return { error: dbPublicError(error, "Could not check the latest request.") };
      if (latest?.id !== id) return { error: "There’s a newer request for this account." };
    } else {
      return { error: "This request hasn’t been decided." };
    }
    const delivery = await notifyApplication(supabase, kind, app.user_id, app.status === "approved" ? app.assigned_target_id : null);
    if (delivery === "sent") redirect(decidedApplicationHref(id, delivery));
    return { error: "The email still didn’t send. The recorded decision hasn’t changed." };
  }

  if (intent === "create") {
    if (kind !== "vendor") return { error: "Choose a listing." };
    if (app.status !== "pending") return { error: "That request is already decided." };
    const { data: created, error } = await supabase
      .rpc("create_and_assign_vendor_application", { p_id: id })
      .single<{ id: string; slug: string }>();
    if (error || !created) {
      return { error: vendorAssignmentError(error, "Could not create and assign that listing.") };
    }
    revalidateVendorAssignment(created.id, created.slug);
    redirect(decidedApplicationHref(id, await notifyApplication(supabase, kind, app.user_id, created.id)));
  }

  if (intent === "reject") {
    if (app.status !== "pending") return { error: "That request is already decided." };
    const { error } = await supabase.rpc("reject_portal_application", { p_id: id });
    if (error) return { error: dbPublicError(error, "Could not turn down that request.") };
    revalidatePath("/admin/applications");
    revalidatePath(kind === "vendor" ? "/vendor" : "/market");
    revalidatePath("/account");
    redirect(decidedApplicationHref(id, await notifyApplication(supabase, kind, app.user_id, null)));
  }

  if (intent !== "assign") return { error: "Choose an action." };
  if (!APPLICATION_ID.test(targetId)) return { error: "Choose a listing." };
  if (app.status !== "pending") return { error: "That request is already decided." };
  const { error } = await supabase.rpc("assign_portal_application", {
    p_id: id,
    p_target_id: targetId,
  });
  if (error) {
    return {
      error: kind === "vendor"
        ? vendorAssignmentError(error, "Could not assign that listing.")
        : dbPublicError(error, "Could not assign that listing."),
      matches: prev?.matches,
    };
  }

  if (kind === "vendor") {
    const { data: listing } = await supabase.from("vendors").select("slug").eq("id", targetId).maybeSingle();
    revalidateVendorAssignment(targetId, listing?.slug ?? null);
  } else {
    const { data: listing } = await supabase.from("markets").select("slug").eq("id", targetId).maybeSingle();
    revalidatePublishedDirectory(listing?.slug ? [`/markets/${listing.slug}`, "/market"] : ["/market"]);
    revalidatePath(`/admin/markets/${targetId}`);
    revalidatePath(`/market/${targetId}`);
    revalidatePath("/admin/applications");
    revalidatePath("/account");
  }
  redirect(decidedApplicationHref(id, await notifyApplication(supabase, kind, app.user_id, targetId)));
}
