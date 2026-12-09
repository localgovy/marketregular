import "server-only";

import { createPublicSupabaseClient } from "@/lib/supabase/public";
import type { SaveAlias } from "@/lib/save-aliases";

export async function loadSaveAliases(): Promise<SaveAlias[]> {
  const supabase = createPublicSupabaseClient();
  if (!supabase) return [];
  const { data, error } = await supabase.from("listing_slug_aliases").select("kind, from_slug, to_slug");
  if (error || !data) {
    if (error) console.error("save aliases", error.message);
    return [];
  }
  return data.flatMap((row) => {
    if ((row.kind !== "market" && row.kind !== "vendor") || row.from_slug === row.to_slug) return [];
    return [{ kind: row.kind, from: row.from_slug, to: row.to_slug }];
  });
}
