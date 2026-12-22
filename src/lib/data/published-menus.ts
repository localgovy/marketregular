import "server-only";

import { unstable_cache } from "next/cache";
import { chunkIds } from "@/lib/data/id-chunks";
import {
  MENU_PUBLIC_PHOTO,
  stripContainsAlcohol,
  stripMenuCategory,
} from "@/lib/data/published-menu-select";
import {
  DIRECTORY_CACHE_BUDGET,
  DIRECTORY_TAG,
  PUBLISHED_ROWS_REVALIDATE_SECONDS,
  serializedBytes,
  vendorMenuTag,
} from "@/lib/directory-cache";
import { menuItemPhotoUrl, publishedMenuSelectMissingPhoto } from "@/lib/menu-item-photo-url";
import { publishedMenuSelectMissingSections } from "@/lib/menu-sections";
import { createServiceClient } from "@/lib/supabase/admin";
import type { MenuItem } from "@/types/database";

// 40 UUIDs keep both the PostgREST URL and the cache tag list small.
const VENDOR_BATCH_SIZE = 40;
const MENU_PAGE_ROWS = 500;
const MENU_CONCURRENCY = 4;

let menuColumns = MENU_PUBLIC_PHOTO;

type MenuColumnError = { message?: string; code?: string };

function missingColumn(error: MenuColumnError, names: string[]) {
  const message = (error.message ?? "").toLowerCase();
  return names.some((name) => message.includes(name)) && (
    error.code === "42703" ||
    error.code === "PGRST204" ||
    message.includes("does not exist") ||
    message.includes("schema cache") ||
    message.includes("could not find")
  );
}

function compatibleMenuColumns(error: MenuColumnError) {
  if (publishedMenuSelectMissingPhoto(error)) {
    return (columns: string) => columns.replace(", image_url", "");
  }
  if (publishedMenuSelectMissingSections(error)) {
    return (columns: string) => columns.replace(", menu_section, menu_section_order", "");
  }
  if (missingColumn(error, ["contains_alcohol"])) return stripContainsAlcohol;
  if (missingColumn(error, ["product_category", "product_slug"])) return stripMenuCategory;
  return null;
}

export function asPublishedMenus(rows: unknown): MenuItem[] {
  if (!Array.isArray(rows)) return [];
  return rows.map((row) => {
    const item = row as MenuItem;
    return {
      ...item,
      menu_section: item.menu_section ?? null,
      menu_section_order:
        typeof item.menu_section_order === "number" && Number.isInteger(item.menu_section_order)
          ? item.menu_section_order
          : null,
      image_url: menuItemPhotoUrl(item.image_url, item.id),
    };
  });
}

type MenuPage = { rows: MenuItem[]; next: string | null };

// Limit the actual DB reads, including background revalidation and overlapping market renders.
const waitingForPage: Array<() => void> = [];
let activePages = 0;

async function withMenuPageSlot<T>(load: () => Promise<T>): Promise<T> {
  if (activePages < MENU_CONCURRENCY) activePages += 1;
  else await new Promise<void>((resume) => waitingForPage.push(resume));
  try {
    return await load();
  } finally {
    const resume = waitingForPage.shift();
    if (resume) resume();
    else activePages -= 1;
  }
}

function cacheSizedPage(rows: MenuItem[]): MenuPage {
  let bytes = 100; // Leave room for the page envelope and cursor.
  let end = 0;
  for (const row of rows) {
    // Next puts the JSON result in a JSON string inside its cache entry.
    bytes += serializedBytes(JSON.stringify(row)) + 1;
    // Keep an oversized individual row intact; it's the smallest unit we can return.
    if (end > 0 && bytes > DIRECTORY_CACHE_BUDGET) break;
    end += 1;
  }
  return {
    rows: rows.slice(0, end),
    next: end < rows.length || rows.length === MENU_PAGE_ROWS ? rows[end - 1].id : null,
  };
}

async function readMenuPage(vendorIds: string[], after: string | null): Promise<MenuPage> {
  return withMenuPageSlot(async () => {
    const supabase = createServiceClient();
    if (!supabase) throw new Error("Directory read failed");
    for (;;) {
      const columns = menuColumns;
      let query = supabase
        .from("published_menus")
        .select(columns)
        .in("vendor_id", vendorIds)
        .order("id")
        .limit(MENU_PAGE_ROWS);
      if (after) query = query.gt("id", after);
      const { data, error } = await query;
      if (!error) return cacheSizedPage(asPublishedMenus(data));

      const fallback = compatibleMenuColumns(error);
      if (!fallback || fallback(columns) === columns) throw new Error(error.message);
      // Remove only the column this query found missing so concurrent probes cannot undo each other.
      menuColumns = fallback(menuColumns);
    }
  });
}

async function readMenuBatch(
  vendorIds: string[],
  retry: (read: () => Promise<MenuPage>) => Promise<MenuPage>,
): Promise<MenuItem[]> {
  const loadPage = unstable_cache(
    (after: string | null) => readMenuPage(vendorIds, after),
    ["published-menu-batch-v1", ...vendorIds],
    {
      revalidate: PUBLISHED_ROWS_REVALIDATE_SECONDS,
      tags: [DIRECTORY_TAG, ...vendorIds.map(vendorMenuTag)],
    },
  );

  const rows: MenuItem[] = [];
  let after: string | null = null;
  for (;;) {
    const page = await retry(() => loadPage(after));
    rows.push(...page.rows);
    if (!page.next) return rows;
    if (after && page.next <= after) throw new Error("Published menu cursor did not advance");
    after = page.next;
  }
}

export async function readPublishedMenus(
  vendorIds: readonly string[],
  retry: (read: () => Promise<MenuPage>) => Promise<MenuPage>,
): Promise<MenuItem[]> {
  const wanted = [...new Set(vendorIds.filter(Boolean).map((id) => id.toLowerCase()))];
  // Equivalent rosters share cache keys even when input order differs.
  const batches = chunkIds([...wanted].sort(), VENDOR_BATCH_SIZE);
  const byVendor = new Map(wanted.map((id) => [id, [] as MenuItem[]]));
  const seen = new Set<string>();
  for (const wave of chunkIds(batches, MENU_CONCURRENCY)) {
    const menus = await Promise.all(wave.map((ids) => readMenuBatch(ids, retry)));
    for (const row of menus.flat()) {
      if (seen.has(row.id)) continue;
      seen.add(row.id);
      byVendor.get(row.vendor_id)?.push(row);
    }
  }
  return [...byVendor.values()].flat();
}
