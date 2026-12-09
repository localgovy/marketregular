export type SaveAlias = {
  kind: "market" | "vendor";
  from: string;
  to: string;
};

/** One hop. The rename trigger collapses longer chains. */
export function followSaveSlug(
  aliases: readonly SaveAlias[],
  kind: "market" | "vendor",
  slug: string,
): string {
  const next = aliases.find((row) => row.kind === kind && row.from === slug)?.to;
  if (!next || next === slug) return slug;
  return next;
}

/** The slug this save is actually stored under, preferring the live one. */
export function storedSaveSlug(
  aliases: readonly SaveAlias[],
  kind: "market" | "vendor",
  stored: readonly string[],
  current: string,
): string | null {
  let aliasHit: string | null = null;
  for (const slug of stored) {
    if (slug === current) return slug;
    if (aliasHit === null && followSaveSlug(aliases, kind, slug) === current) aliasHit = slug;
  }
  return aliasHit;
}

export function currentSaveSlugs(
  aliases: readonly SaveAlias[],
  kind: "market" | "vendor",
  stored: readonly string[],
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const slug of stored) {
    const next = followSaveSlug(aliases, kind, slug);
    if (seen.has(next)) continue;
    seen.add(next);
    out.push(next);
  }
  return out;
}
