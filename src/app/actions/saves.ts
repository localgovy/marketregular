"use server";

import { createServiceClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { requireOnboardedUser } from "@/lib/writable-user";
import { getBlogPost } from "@/lib/blog";
import {
  listingDetailJson,
  listingFromInput,
  validSaveSlug,
  type SavedListing,
} from "@/lib/listing-saves";
import { productDetailJson, productFromInput, type SavedProduct } from "@/lib/product-saves";
import { savesFromRows, type SaveKind, type Saves } from "@/lib/saves";
import { revalidatePath } from "next/cache";
import { z } from "zod";

function validKind(kind: string): kind is Exclude<SaveKind, "listing" | "product"> {
  return kind === "market" || kind === "vendor" || kind === "blog";
}

async function publishedVendorSlugs(slugs: string[]) {
  if (!slugs.length) return new Set<string>();
  const supabase = createServiceClient();
  if (!supabase) return null;
  const { data, error } = await supabase
    .from("published_vendors")
    .select("slug")
    .eq("status", "published")
    .in("slug", slugs);
  if (error) return null;
  return new Set((data ?? []).map((row) => row.slug));
}

async function listSaves(
  supabase: NonNullable<Awaited<ReturnType<typeof createServerSupabaseClient>>>,
  userId: string,
): Promise<Saves | null> {
  const { data, error } = await supabase
    .from("saves")
    .select("kind, slug, detail")
    .eq("user_id", userId);
  if (error) {
    console.error("listSaves", error);
    return null;
  }
  return savesFromRows(data);
}

function touchSavedPaths() {
  revalidatePath("/account");
  revalidatePath("/saved");
}

export async function persistSave(kind: SaveKind, slug: string, saved: boolean): Promise<Saves | null> {
  if (!validKind(kind) || !validSaveSlug(slug)) return null;
  if (kind === "blog" && !getBlogPost(slug)) return null;
  const gate = await requireOnboardedUser();
  if (gate.error || !gate.supabase || !gate.user) return null;
  const supabase = gate.supabase;
  const user = gate.user;

  if (saved) {
    const { error } = await supabase.from("saves").insert({ user_id: user.id, kind, slug });
    if (error && error.code !== "23505") return null;
  } else {
    if (kind === "blog") {
      const existing = await listSaves(supabase, user.id);
      if (!existing) return null;
      const listingSlugs = existing.listings
        .filter((row) => row.blog === slug)
        .map((row) => row.slug);
      if (listingSlugs.length) {
        const listingDelete = await supabase
          .from("saves")
          .delete()
          .eq("user_id", user.id)
          .eq("kind", "listing")
          .in("slug", listingSlugs);
        if (listingDelete.error) return null;
      }
    }
    const { error } = await supabase
      .from("saves")
      .delete()
      .eq("user_id", user.id)
      .eq("kind", kind)
      .eq("slug", slug);
    if (error) return null;
  }

  touchSavedPaths();
  return listSaves(supabase, user.id);
}

export async function persistListingSaves(
  inputs: Array<Omit<SavedListing, "slug">>,
  saved: boolean,
): Promise<Saves | null> {
  const listings: SavedListing[] = [];
  for (const input of inputs) {
    const listing = listingFromInput(input);
    if (!listing) {
      console.error("persistListingSaves invalid listing");
      return null;
    }
    if (!getBlogPost(listing.blog)) return null;
    listings.push(listing);
  }
  if (!listings.length) return null;

  const gate = await requireOnboardedUser();
  if (gate.error || !gate.supabase || !gate.user) return null;
  const supabase = gate.supabase;
  const user = gate.user;

  if (saved) {
    const blogs = [...new Set(listings.map((row) => row.blog))];
    const { data: existingBlogs, error: existingError } = await supabase
      .from("saves")
      .select("slug")
      .eq("user_id", user.id)
      .eq("kind", "blog")
      .in("slug", blogs);
    if (existingError) return null;
    const already = new Set((existingBlogs ?? []).map((row) => row.slug));
    const { error: blogError } = await supabase.from("saves").upsert(
      blogs.map((slug) => ({ user_id: user.id, kind: "blog" as const, slug })),
      { onConflict: "user_id,kind,slug", ignoreDuplicates: true },
    );
    if (blogError) return null;
    const { error: listingError } = await supabase.from("saves").upsert(
      listings.map((listing) => ({
        user_id: user.id,
        kind: "listing" as const,
        slug: listing.slug,
        detail: listingDetailJson(listing),
      })),
      { onConflict: "user_id,kind,slug", ignoreDuplicates: true },
    );
    if (listingError) {
      console.error("persistListingSaves insert", listingError);
      const created = blogs.filter((slug) => !already.has(slug));
      if (created.length) {
        await supabase
          .from("saves")
          .delete()
          .eq("user_id", user.id)
          .eq("kind", "blog")
          .in("slug", created);
      }
      return null;
    }
  } else {
    const { error } = await supabase
      .from("saves")
      .delete()
      .eq("user_id", user.id)
      .eq("kind", "listing")
      .in(
        "slug",
        listings.map((row) => row.slug),
      );
    if (error) return null;
  }

  touchSavedPaths();
  return listSaves(supabase, user.id);
}

export async function persistProductSave(
  input: unknown,
  saved: boolean,
): Promise<Saves | null> {
  const product = productFromInput(input);
  if (!product) return null;
  const gate = await requireOnboardedUser();
  if (gate.error || !gate.supabase || !gate.user) return null;
  const supabase = gate.supabase;
  const user = gate.user;

  if (saved) {
    const published = await publishedVendorSlugs([product.vendorSlug]);
    if (!published?.has(product.vendorSlug)) return null;
    const { error } = await supabase.from("saves").insert({
      user_id: user.id,
      kind: "product",
      slug: product.slug,
      detail: productDetailJson(product),
    });
    if (error && error.code !== "23505") return null;
  } else {
    const { error } = await supabase
      .from("saves")
      .delete()
      .eq("user_id", user.id)
      .eq("kind", "product")
      .eq("slug", product.slug);
    if (error) return null;
  }

  touchSavedPaths();
  return listSaves(supabase, user.id);
}

export async function persistListingSave(
  input: Omit<SavedListing, "slug">,
  saved: boolean,
): Promise<Saves | null> {
  return persistListingSaves([input], saved);
}

const MAX_SAVES = 200;

const localSavesSchema = z.object({
  markets: z.array(z.string().max(200)).max(MAX_SAVES).optional(),
  vendors: z.array(z.string().max(200)).max(MAX_SAVES).optional(),
  blogs: z.array(z.string().max(200)).max(MAX_SAVES).optional(),
  listings: z
    .array(
      z.object({
        blog: z.string().max(500),
        heading: z.string().max(500),
        hours: z.string().max(500),
        marketSlug: z.string().max(200),
        marketName: z.string().max(200),
        ratingAvg: z.number().nullable().optional(),
        reviewCount: z.number().nullable().optional(),
        vendors: z
          .array(z.object({ name: z.string().max(200), slug: z.string().max(200) }).passthrough())
          .max(40)
          .optional(),
        order: z.number().optional(),
      }),
    )
    .max(MAX_SAVES)
    .optional(),
  products: z.array(z.unknown()).max(MAX_SAVES).optional(),
});

export async function mergeSaves(local: Saves, dropped: string[] = []): Promise<Saves | null> {
  const parsed = localSavesSchema.safeParse(local);
  if (!parsed.success) return null;
  const droppedParsed = z.array(z.string().max(200)).max(400).safeParse(dropped);
  const source = parsed.data;
  const gate = await requireOnboardedUser();
  if (gate.error || !gate.supabase || !gate.user) return null;
  const supabase = gate.supabase;
  const user = gate.user;

  const rows: Array<{
    user_id: string;
    kind: SaveKind;
    slug: string;
    detail?: ReturnType<typeof listingDetailJson> | ReturnType<typeof productDetailJson>;
  }> = [];
  for (const slug of source.markets ?? []) {
    if (validSaveSlug(slug)) rows.push({ user_id: user.id, kind: "market", slug });
  }
  for (const slug of source.vendors ?? []) {
    if (validSaveSlug(slug)) rows.push({ user_id: user.id, kind: "vendor", slug });
  }
  for (const slug of source.blogs ?? []) {
    if (validSaveSlug(slug) && getBlogPost(slug)) {
      rows.push({ user_id: user.id, kind: "blog", slug });
    }
  }
  for (const item of source.listings ?? []) {
    const listing = listingFromInput(item);
    if (!listing || !getBlogPost(listing.blog)) continue;
    rows.push({ user_id: user.id, kind: "blog", slug: listing.blog });
    rows.push({
      user_id: user.id,
      kind: "listing",
      slug: listing.slug,
      detail: listingDetailJson(listing),
    });
  }
  const productRows: SavedProduct[] = [];
  for (const item of source.products ?? []) {
    const product = productFromInput(item);
    if (product) productRows.push(product);
  }
  const published = await publishedVendorSlugs([
    ...new Set(productRows.map((product) => product.vendorSlug)),
  ]);
  if (!published) return null;
  for (const product of productRows) {
    if (!published.has(product.vendorSlug)) continue;
    rows.push({
      user_id: user.id,
      kind: "product",
      slug: product.slug,
      detail: productDetailJson(product),
    });
  }
  const existing = await listSaves(supabase, user.id);
  if (!existing) return null;
  const have = new Set([
    ...existing.markets.map((slug) => `market:${slug}`),
    ...existing.vendors.map((slug) => `vendor:${slug}`),
    ...existing.blogs.map((slug) => `blog:${slug}`),
    ...existing.listings.map((row) => `listing:${row.slug}`),
    ...(existing.products ?? []).map((row) => `product:${row.slug}`),
  ]);
  const skip = new Set(droppedParsed.success ? droppedParsed.data : []);
  const novel = rows.filter((row) => {
    const key = `${row.kind}:${row.slug}`;
    return !have.has(key) && !skip.has(key);
  });
  const room = Math.max(0, MAX_SAVES - have.size);
  const capped = novel.slice(0, room);
  if (capped.length) {
    const { error } = await supabase
      .from("saves")
      .upsert(capped, { onConflict: "user_id,kind,slug", ignoreDuplicates: true });
    if (error) return null;
  }

  touchSavedPaths();
  return listSaves(supabase, user.id);
}
