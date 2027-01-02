"use server";

import { listMarkets, listSchedules } from "@/lib/data/catalog";
import { SITE_NAME } from "@/lib/constants";
import { sanitizeMailHeader } from "@/lib/mail-header";
import {
  clientIp,
  hashMailKey,
  releaseMailSlot,
  releaseSiteMailSlot,
  takeMailSlot,
  takeSiteMailSlot,
} from "@/lib/mail-limit";
import { fetchMyProfile } from "@/lib/my-profile";
import { createServiceClient } from "@/lib/supabase/admin";
import { requireOnboardedUser } from "@/lib/writable-user";
import { visitPlanHtml, visitPlanText, weekPlanForSlugs } from "@/lib/visit-plan";
import { visitPlanWaitCopy, visitPlanWaitMs } from "@/lib/visit-plan-limit";
import type { MarketSchedule } from "@/types/database";
import { Resend } from "resend";
import { z } from "zod";

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

function validSlug(slug: string) {
  return slug.length >= 1 && slug.length <= 160 && SLUG.test(slug);
}

export async function emailVisitPlan(slugs: string[]) {
  const parsedSlugs = z.array(z.string()).safeParse(slugs);
  if (!parsedSlugs.success) return { error: "Pick at least one market first." };
  const key = process.env.RESEND_API_KEY?.trim();
  const from = process.env.RESEND_FROM?.trim();
  if (!key || !from) {
    return { error: "Visit email is not set up yet." };
  }

  const gate = await requireOnboardedUser();
  if (gate.error || !gate.supabase || !gate.user) return { error: gate.error ?? "Sign in first." };
  const supabase = gate.supabase;
  const user = gate.user;
  if (!user.email) return { error: "Sign in first." };

  const profile = await fetchMyProfile(supabase);
  if (!profile) return { error: "Sign in first." };

  const stored = profile.favorite_market_slugs;
  const requested = parsedSlugs.data;
  const picked = (requested.length ? requested : stored).filter(validSlug);
  const unique = [...new Set(picked)].slice(0, 3);
  if (unique.length === 0) return { error: "Pick at least one market first." };

  const waitMs = visitPlanWaitMs(profile.visit_plan_emailed_at);
  if (waitMs > 0) {
    return { error: null, wait: true, message: visitPlanWaitCopy(waitMs) };
  }

  const service = createServiceClient();
  if (!service) return { error: "Visit email is not set up yet." };

  const ip = await clientIp();
  const keys = [hashMailKey(`ip:${ip}|email:${user.email}`), hashMailKey(`user:${user.id}`)];
  const allowed = await takeMailSlot(service, "visit", keys);
  if (!allowed || !(await takeSiteMailSlot())) {
    if (allowed) await releaseMailSlot(service, "visit", keys);
    return {
      error: null,
      wait: true,
      message: "Already sent a few times today. Try again tomorrow.",
    };
  }

  const [markets, schedules] = await Promise.all([listMarkets(), listSchedules()]);
  const scheduleMap = new Map<string, MarketSchedule[]>();
  for (const row of schedules) {
    const list = scheduleMap.get(row.market_id) ?? [];
    list.push(row);
    scheduleMap.set(row.market_id, list);
  }
  const groups = weekPlanForSlugs(unique, markets, scheduleMap);

  const resend = new Resend(key);
  const { error } = await resend.emails.send({
    from,
    to: user.email,
    subject: sanitizeMailHeader(`This week’s markets — ${SITE_NAME}`),
    text: visitPlanText(groups),
    html: visitPlanHtml(groups),
  });
  if (error) {
    await releaseMailSlot(service, "visit", keys);
    await releaseSiteMailSlot();
    return { error: "Could not send right now." };
  }

  const { error: stampError } = await service.rpc("stamp_visit_plan_emailed_at", {
    p_user_id: user.id,
  });
  if (stampError) return { error: "The email went out, but the send could not be recorded." };
  return { error: null, message: `Sent to ${user.email}` };
}
