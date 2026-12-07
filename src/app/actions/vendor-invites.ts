"use server";

import { WEEKDAYS } from "@/lib/constants";
import { formatHours } from "@/lib/schedule";
import { dbPublicError } from "@/lib/public-error";
import { hashMailKey, releaseMailSlot, takeMailSlot, takeOwnerSaveSlot } from "@/lib/mail-limit";
import { revalidatePublishedDirectory } from "@/lib/revalidate-directory";
import { createServiceClient } from "@/lib/supabase/admin";
import { createAuthedServerClient } from "@/lib/supabase/server";
import { mustSetPassword } from "@/lib/password-gate";
import { sendVendorInviteMail } from "@/lib/vendor-invite-mail";
import { isUuid, type PortalResult } from "@/lib/vendor-portal";
import {
  INVITE_PAGE,
  inviteCategories,
  inviteDays,
  inviteMessage,
  inviteNote,
  inviteSearchWords,
  presentMarketInviteDesk,
  presentVendorInbox,
  presentVendorSearch,
  rankVendorSearch,
  type InviteSort,
  type MarketInvitePending,
  type MarketInviteReply,
  type VendorInboxInvite,
  type VendorSearchCard,
} from "@/lib/vendor-invite";
import { revalidatePath } from "next/cache";

const SORTS = new Set<InviteSort>(["fit", "name", "nearest"]);

function portalError(error: { message?: string; code?: string } | null, fallback: string): PortalResult {
  if (!error) return { error: fallback };
  if (error.code === "42501") return { error: "That listing is not yours." };
  if (error.code === "23505") return { error: "You already invited this vendor." };
  return { error: dbPublicError(error, fallback) };
}

async function session() {
  const { supabase, user } = await createAuthedServerClient();
  if (!supabase || !user) return { supabase: null, user: null };
  return { supabase, user };
}

async function ownedMarket(id: string, save: boolean) {
  const { supabase, user } = await session();
  if (!supabase || !user) return { error: "Sign in first." as const, supabase: null, user: null };
  if (mustSetPassword(user.app_metadata)) {
    return { error: "Set a password first." as const, supabase: null, user: null };
  }
  if (save && !(await takeOwnerSaveSlot(user.id))) {
    return { error: "Wait a bit, then try again." as const, supabase: null, user: null };
  }
  if (!isUuid(id)) return { error: "That market is missing." as const, supabase: null, user: null };
  const { data, error } = await supabase.rpc("owns_market", { p_id: id });
  if (error || data !== true) return { error: "That market is not yours." as const, supabase: null, user: null };
  return { error: null, supabase, user };
}

async function ownedVendor(id: string, save: boolean) {
  const { supabase, user } = await session();
  if (!supabase || !user) return { error: "Sign in first." as const, supabase: null, user: null };
  if (mustSetPassword(user.app_metadata)) {
    return { error: "Set a password first." as const, supabase: null, user: null };
  }
  if (save && !(await takeOwnerSaveSlot(user.id))) {
    return { error: "Wait a bit, then try again." as const, supabase: null, user: null };
  }
  if (!isUuid(id)) return { error: "That vendor is missing." as const, supabase: null, user: null };
  const { data, error } = await supabase.rpc("owns_vendor", { p_id: id });
  if (error || data !== true) return { error: "That vendor is not yours." as const, supabase: null, user: null };
  return { error: null, supabase, user };
}

function text(formData: FormData, name: string) {
  return String(formData.get(name) ?? "");
}

function daysOf(formData: FormData) {
  return formData
    .getAll("days")
    .map((value) => Number(value))
    .filter((day) => Number.isInteger(day) && day >= 0 && day <= 6);
}

function categoriesOf(formData: FormData) {
  return inviteCategories(formData.getAll("categories").map((value) => String(value)));
}

async function inviteMailSlot(marketId: string) {
  const service = createServiceClient();
  if (!service) return { service: null, held: false, blocked: false, keys: [] as string[] };
  const keys = [hashMailKey(`invite:${marketId}`)];
  const ok = await takeMailSlot(service, "invite", keys);
  if (!ok) return { service, held: false, blocked: true, keys };
  return { service, held: true, blocked: false, keys };
}

function whenLine(
  days: number[],
  schedules: { weekday: number; opens_at: string; closes_at: string }[],
) {
  return days
    .map((day) => {
      const clocks = schedules
        .filter((row) => Number(row.weekday) === day)
        .map((row) => formatHours(String(row.opens_at), String(row.closes_at)));
      const name = WEEKDAYS[day] ?? "";
      return clocks.length ? `${name}, ${clocks.join(", ")}` : name;
    })
    .filter(Boolean)
    .join("\n");
}

function changedSlugs(data: unknown) {
  if (!data || typeof data !== "object") return null;
  const row = data as Record<string, unknown>;
  const marketId = typeof row.market_id === "string" ? row.market_id : "";
  const vendorId = typeof row.vendor_id === "string" ? row.vendor_id : "";
  if (!marketId || !vendorId) return null;
  return {
    marketId,
    vendorId,
    marketSlug: typeof row.market_slug === "string" ? row.market_slug : "",
    vendorSlug: typeof row.vendor_slug === "string" ? row.vendor_slug : "",
  };
}

export async function loadMarketInviteDesk(marketId: string): Promise<{
  error: string | null;
  categories: string[];
  messageTemplate: string;
  pending: MarketInvitePending[];
  replies: MarketInviteReply[];
}> {
  const gate = await ownedMarket(marketId, false);
  if (gate.error || !gate.supabase) {
    return {
      error: gate.error ?? "That market is not yours.",
      categories: [],
      messageTemplate: "",
      pending: [],
      replies: [],
    };
  }
  const { data, error } = await gate.supabase.rpc("market_invite_desk", { p_market_id: marketId });
  if (error) {
    return {
      error: portalError(error, "Could not load invitations.").error,
      categories: [],
      messageTemplate: "",
      pending: [],
      replies: [],
    };
  }
  const desk = presentMarketInviteDesk(data);
  return { error: null, ...desk };
}

export async function saveMarketInvitePrefs(formData: FormData): Promise<PortalResult> {
  const marketId = text(formData, "market_id");
  const gate = await ownedMarket(marketId, true);
  if (gate.error || !gate.supabase) return { error: gate.error ?? "That market is not yours." };
  const message = text(formData, "message").trim();
  if (message.length > 2000) return { error: "Keep the invitation shorter." };
  const { error } = await gate.supabase.rpc("save_market_invite_prefs", {
    p_market_id: marketId,
    p_categories: categoriesOf(formData),
    p_message: message,
  });
  if (error) return portalError(error, "Could not save that.");
  revalidatePath(`/market/${marketId}`);
  return { error: null, message: "Saved." };
}

export async function searchVendorsForMarket(input: {
  marketId: string;
  query: string;
  category: string;
  hideRoster: boolean;
  hidePending: boolean;
  near: boolean;
  weekday: boolean;
  reachableOnly: boolean;
  lookingFor: string[];
  sort: string;
}): Promise<{ error: string | null; notice: string | null; vendors: VendorSearchCard[] }> {
  const gate = await ownedMarket(input.marketId, false);
  if (gate.error || !gate.supabase) {
    return { error: gate.error ?? "That market is not yours.", notice: null, vendors: [] };
  }
  const sort: InviteSort = SORTS.has(input.sort as InviteSort) ? (input.sort as InviteSort) : "fit";
  const category = input.category.trim().toLowerCase();
  const categories = inviteCategories([category]);
  if (category && categories.length === 0) {
    return { error: "That category is not allowed.", notice: null, vendors: [] };
  }
  const query = input.query.trim().slice(0, 80);
  const words = inviteSearchWords(query);
  if (query && words.length === 0) {
    return { error: null, notice: "Type at least two letters.", vendors: [] };
  }
  const { data, error } = await gate.supabase.rpc("search_vendors_for_market", {
    p_market_id: input.marketId,
    p_words: words,
    p_category: categories[0] ?? null,
    p_hide_roster: input.hideRoster,
    p_hide_pending: input.hidePending,
    p_near: input.near,
    p_weekday: input.weekday,
    p_reachable_only: input.reachableOnly,
    p_looking: inviteCategories(input.lookingFor),
    p_sort: sort,
  });
  if (error) {
    if (error.code === "57014") {
      return { error: "That search took too long. Add a name or a category.", notice: null, vendors: [] };
    }
    return { error: portalError(error, "Could not search vendors.").error, notice: null, vendors: [] };
  }
  const parsed = presentVendorSearch(data);
  const ranked = rankVendorSearch(parsed.vendors, sort, parsed.lookingFor, parsed.rosterCounts);
  return { error: null, notice: null, vendors: ranked.slice(0, INVITE_PAGE) };
}

export async function sendMarketVendorInvite(formData: FormData): Promise<PortalResult & { inviteId?: string }> {
  const marketId = text(formData, "market_id");
  const vendorId = text(formData, "vendor_id");
  const gate = await ownedMarket(marketId, false);
  if (gate.error || !gate.supabase) return { error: gate.error ?? "That market is not yours." };
  if (!isUuid(vendorId)) return { error: "That vendor is missing." };
  const message = inviteMessage(text(formData, "message"));
  if (!message) return { error: text(formData, "message").trim().length > 2000 ? "Keep the invitation shorter." : "Write an invitation." };
  const openDays = text(formData, "open_days")
    .split(",")
    .map((value) => Number(value))
    .filter((day) => Number.isInteger(day) && day >= 0 && day <= 6);
  const chosen = inviteDays(daysOf(formData), openDays);
  if (!chosen) {
    return { error: openDays.length ? "Pick days the market is open." : "That market has no hours yet." };
  }

  const mail = await inviteMailSlot(marketId);
  if (mail.blocked) return { error: "Wait a bit, then try again." };

  const { data, error } = await gate.supabase.rpc("send_market_vendor_invite", {
    p_market_id: marketId,
    p_vendor_id: vendorId,
    p_message: message,
    p_days: chosen,
  });
  if (error || typeof data !== "string") {
    if (mail.service && mail.held) await releaseMailSlot(mail.service, "invite", mail.keys);
    return portalError(error, "Could not send that invitation.");
  }

  const sent = await deliverInviteMail(mail.service, {
    marketId,
    vendorId,
    message,
    days: chosen,
  });
  revalidatePath(`/market/${marketId}`);
  revalidatePath(`/vendor/${vendorId}`);
  if (!sent.emailed) {
    return {
      error: null,
      inviteId: data,
      message: sent.reason === "wait"
        ? "The invitation is in their inbox. Wait a bit before the email can go out."
        : "The invitation is saved. The email was not sent.",
    };
  }
  return { error: null, inviteId: data, message: "Invited." };
}

async function deliverInviteMail(
  service: ReturnType<typeof createServiceClient>,
  input: { marketId: string; vendorId: string; message: string; days: number[] },
) {
  if (!service) return { emailed: false, reason: "missing" as const };
  const [{ data: market }, { data: vendor }, { data: hours }] = await Promise.all([
    service.from("markets").select("name, slug").eq("id", input.marketId).maybeSingle(),
    service.from("vendors").select("claimed_by, email").eq("id", input.vendorId).maybeSingle(),
    service.from("market_schedules").select("weekday, opens_at, closes_at").eq("market_id", input.marketId),
  ]);
  const marketRow = market as { name?: string; slug?: string } | null;
  const vendorRow = vendor as { claimed_by?: string | null; email?: string | null } | null;
  let to = "";
  if (vendorRow?.claimed_by) {
    const { data: owners } = await service.rpc("auth_emails_for_users", { p_ids: [vendorRow.claimed_by] });
    const row = Array.isArray(owners) ? (owners[0] as { email?: string } | undefined) : null;
    to = row?.email?.trim() ?? "";
  }
  if (!to) to = vendorRow?.email?.trim() ?? "";
  if (!to.includes("@")) return { emailed: false, reason: "missing" as const };
  const siteOk = await takeMailSlot(service, "mail_site", ["site"]);
  if (!siteOk) return { emailed: false, reason: "wait" as const };
  const schedules = Array.isArray(hours)
    ? (hours as { weekday: number; opens_at: string; closes_at: string }[])
    : [];
  const mailed = await sendVendorInviteMail(to, {
    marketName: marketRow?.name?.trim() || "A market",
    message: input.message,
    when: whenLine(input.days, schedules),
    vendorId: input.vendorId,
    marketSlug: marketRow?.slug?.trim() || "",
    claimed: Boolean(vendorRow?.claimed_by),
  });
  if (!mailed.sent) {
    await releaseMailSlot(service, "mail_site", ["site"]);
    return { emailed: false, reason: "send" as const };
  }
  return { emailed: true, reason: "sent" as const };
}

export async function withdrawMarketVendorInvite(formData: FormData): Promise<PortalResult> {
  const marketId = text(formData, "market_id");
  const inviteId = text(formData, "invite_id");
  const gate = await ownedMarket(marketId, true);
  if (gate.error || !gate.supabase) return { error: gate.error ?? "That market is not yours." };
  if (!isUuid(inviteId)) return { error: "That invitation is missing." };
  const { error } = await gate.supabase.rpc("withdraw_market_vendor_invite", { p_invite_id: inviteId });
  if (error) return portalError(error, "Could not withdraw that invitation.");
  revalidatePath(`/market/${marketId}`);
  return { error: null, message: "Invitation withdrawn." };
}

export async function loadVendorInviteInbox(vendorId: string): Promise<{
  error: string | null;
  invitesOpen: boolean;
  invites: VendorInboxInvite[];
  known: boolean;
}> {
  const gate = await ownedVendor(vendorId, false);
  if (gate.error || !gate.supabase) {
    return { error: gate.error ?? "That vendor is not yours.", invitesOpen: true, invites: [], known: false };
  }
  const { data, error } = await gate.supabase.rpc("vendor_invite_inbox", { p_vendor_id: vendorId });
  if (error) {
    return { error: portalError(error, "Could not load invitations.").error, invitesOpen: true, invites: [], known: false };
  }
  const inbox = presentVendorInbox(data);
  return { error: null, ...inbox, known: true };
}

export async function respondMarketVendorInvite(formData: FormData): Promise<PortalResult> {
  const vendorId = text(formData, "vendor_id");
  const inviteId = text(formData, "invite_id");
  const gate = await ownedVendor(vendorId, true);
  if (gate.error || !gate.supabase) return { error: gate.error ?? "That vendor is not yours." };
  if (!isUuid(inviteId)) return { error: "That invitation is missing." };
  const note = inviteNote(text(formData, "note"));
  if (note == null) return { error: "Keep the invitation note shorter." };
  const accept = text(formData, "accept") === "1";
  const { data, error } = await gate.supabase.rpc("respond_market_vendor_invite", {
    p_invite_id: inviteId,
    p_accept: accept,
    p_note: note,
  });
  if (error) return portalError(error, accept ? "Could not accept that invitation." : "Could not decline that invitation.");
  const slugs = changedSlugs(data);
  if (accept && slugs) {
    revalidatePublishedDirectory([
      slugs.marketSlug ? `/markets/${slugs.marketSlug}` : "",
      slugs.vendorSlug ? `/vendors/${slugs.vendorSlug}` : "",
      `/market/${slugs.marketId}`,
      `/vendor/${slugs.vendorId}`,
    ]);
  } else {
    revalidatePath(`/vendor/${vendorId}`);
  }
  return { error: null, message: accept ? "You are on the market roster." : "Invitation declined." };
}

export async function setVendorInvitesOpen(formData: FormData): Promise<PortalResult> {
  const vendorId = text(formData, "vendor_id");
  const gate = await ownedVendor(vendorId, true);
  if (gate.error || !gate.supabase) return { error: gate.error ?? "That vendor is not yours." };
  const open = text(formData, "open") === "1";
  const { error } = await gate.supabase.rpc("set_vendor_invites_open", {
    p_vendor_id: vendorId,
    p_open: open,
  });
  if (error) return portalError(error, "Could not update invitations.");
  revalidatePath(`/vendor/${vendorId}`);
  return { error: null, message: open ? "You are taking invitations." : "Invitations are paused." };
}
