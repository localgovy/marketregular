"use server";

import { listMarkets } from "@/lib/data/catalog";
import { safePath } from "@/lib/auth-redirect";
import { createServiceClient } from "@/lib/supabase/admin";
import { takeHandleSlot } from "@/lib/mail-limit";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { requireOnboardedUser, requireWritableUser } from "@/lib/writable-user";
import { normalizeUsername, usernameError } from "@/lib/username";
import { dbPublicError } from "@/lib/public-error";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

function validSlug(slug: string) {
  return slug.length >= 1 && slug.length <= 160 && SLUG.test(slug);
}

export async function usernameAvailable(raw: string) {
  const error = usernameError(raw);
  if (error) return { available: false as const, error };
  const username = normalizeUsername(raw);
  const supabase = await createServerSupabaseClient();
  if (!supabase) return { available: false as const, error: "Supabase is not configured yet." };
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { available: false as const, error: "Sign in first." };
  const slot = await takeHandleSlot(user.id);
  if (slot === "limited") {
    return { available: false as const, error: "Too many handle checks. Wait a bit, then try again." };
  }
  if (slot !== "ok") return { available: false as const, error: "Could not check that handle." };
  const { data, error: queryError } = await supabase.rpc("username_is_taken", {
    p_username: username,
  });
  if (!queryError && typeof data === "boolean") {
    if (data) return { available: false as const, error: "That handle is taken." };
    return { available: true as const, error: null };
  }
  // The check function is not on this database yet. The service role can see
  // every handle; the reply is still only taken or free.
  const missing =
    queryError?.code === "PGRST202" ||
    (queryError?.message ?? "").toLowerCase().includes("username_is_taken");
  if (missing) {
    const service = createServiceClient();
    if (service) {
      const { data: row, error: lookupError } = await service
        .from("profiles")
        .select("id")
        .eq("username", username)
        .maybeSingle();
      if (!lookupError) {
        if (row && row.id !== user.id) return { available: false as const, error: "That handle is taken." };
        return { available: true as const, error: null };
      }
    }
  }
  console.error("onboarding.username", queryError?.code ?? "unknown");
  return { available: false as const, error: "Could not check that handle." };
}

export async function completeOnboarding(formData: FormData) {
  const gate = await requireWritableUser();
  if (gate.error || !gate.supabase || !gate.user) return { error: gate.error ?? "Sign in first." };
  const supabase = gate.supabase;
  const user = gate.user;

  const next = safePath(formData.get("next"));
  const username = normalizeUsername(String(formData.get("username") ?? ""));
  const formatError = usernameError(username);
  if (formatError) return { error: formatError, field: "handle" as const };

  const slugs = ["favorite_0", "favorite_1", "favorite_2"]
    .map((key) => String(formData.get(key) ?? "").trim())
    .filter(Boolean);
  if (slugs.length !== 3 || new Set(slugs).size !== 3) {
    return { error: "Pick three different markets.", field: "markets" as const };
  }
  if (!slugs.every(validSlug)) return { error: "Those markets are not valid.", field: "markets" as const };

  const markets = await listMarkets();
  const published = new Set(markets.map((market) => market.slug));
  if (slugs.some((slug) => !published.has(slug))) {
    return {
      error: "A market you picked is no longer available. Choose a replacement.",
      field: "markets" as const,
      unavailable: slugs.filter((slug) => !published.has(slug)),
    };
  }

  const taken = await usernameAvailable(username);
  if (!taken.available) return { error: taken.error ?? "That handle is taken.", field: "handle" as const };

  const patch = {
    username,
    favorite_market_slugs: slugs,
  };
  const { data: updated, error } = await supabase
    .from("profiles")
    .update(patch)
    .eq("id", user.id)
    .select("id")
    .maybeSingle();
  if (error) {
    if (error.code === "23505") return { error: "That handle is taken.", field: "handle" as const };
    return { error: dbPublicError(error, "Could not finish setting up this account.") };
  }

  if (!updated) {
    const meta = user.user_metadata ?? {};
    const fromMeta = [meta.display_name, meta.full_name, meta.name].find(
      (value) => typeof value === "string" && value.trim(),
    );
    const displayName =
      (typeof fromMeta === "string" ? fromMeta.trim().slice(0, 60) : "") || "Regular";
    const avatar =
      (typeof meta.avatar_url === "string" && meta.avatar_url) ||
      (typeof meta.picture === "string" && meta.picture) ||
      null;
    const { error: insertError } = await supabase.from("profiles").insert({
      id: user.id,
      display_name: displayName,
      avatar_url: avatar,
      ...patch,
    });
    if (insertError) {
      if (insertError.code === "23505") return { error: "That handle is taken.", field: "handle" as const };
      return { error: dbPublicError(insertError, "Could not finish setting up this account.") };
    }
  }

  const rows = slugs.map((slug) => ({ user_id: user.id, kind: "market" as const, slug }));
  const { error: saveError } = await supabase.from("saves").upsert(rows, {
    onConflict: "user_id,kind,slug",
    ignoreDuplicates: true,
  });
  if (saveError) return { error: dbPublicError(saveError, "Could not save those markets.") };

  const { data: stamped, error: stampError } = await supabase.rpc("stamp_onboarded_at");
  if (stampError || !stamped) {
    const service = createServiceClient();
    if (!service) {
      return { error: "Could not finish setting up this account. Try again." };
    }
    const { data: retry, error: retryError } = await service.rpc("stamp_onboarded_at", {
      p_user_id: user.id,
    });
    if (retryError || !retry) {
      return { error: "Could not finish setting up this account. Try again." };
    }
  }

  revalidatePath("/account");
  revalidatePath("/saved");
  revalidatePath("/onboarding");
  redirect(next === "/onboarding" ? "/account" : next);
}

export async function updateUsername(formData: FormData) {
  const gate = await requireOnboardedUser();
  if (gate.error || !gate.supabase || !gate.user) return { error: gate.error ?? "Sign in first." };
  const supabase = gate.supabase;
  const user = gate.user;
  const username = normalizeUsername(String(formData.get("username") ?? ""));
  const formatError = usernameError(username);
  if (formatError) return { error: formatError };
  const taken = await usernameAvailable(username);
  if (!taken.available) return { error: taken.error ?? "That handle is taken." };
  const { data: updated, error } = await supabase.from("profiles").update({ username }).eq("id", user.id).select("id").maybeSingle();
  if (error || !updated) {
    if (error?.code === "23505") return { error: "That handle is taken." };
    return { error: dbPublicError(error, "Could not save that handle.") };
  }
  revalidatePath("/account");
  return { error: null };
}
