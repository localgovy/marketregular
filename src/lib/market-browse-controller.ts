export type BrowseRequest = {
  market: string;
  query: string;
  category: string | null;
  day: string;
  sort: string;
};

export function browseNeedsNetwork(input: BrowseRequest) {
  return Boolean(input.query.trim() || input.category || input.day !== "all" || input.sort !== "ranked");
}

export function browseRequestKey(input: BrowseRequest) {
  return [input.market, input.query.trim(), input.category ?? "", input.day, input.sort].join("|");
}

export function browseParams(input: BrowseRequest) {
  const params = new URLSearchParams();
  if (input.query.trim()) params.set("q", input.query.trim());
  if (input.category) params.set("cat", input.category);
  if (input.day !== "all") params.set("day", input.day);
  params.set("sort", input.sort);
  return params;
}

export function acceptBrowseReply(started: number, latest: number, aborted: boolean) {
  return !aborted && started === latest;
}

export function vendorsFromHits<T extends { slug: string }>(vendors: T[], hits: Record<string, unknown>, filtering: boolean) {
  if (!filtering) return vendors;
  return vendors.filter((vendor) => Object.prototype.hasOwnProperty.call(hits, vendor.slug));
}

export function vendorsFromApi<T extends { slug: string }>(api: Array<{ slug: string }>, catalog: T[]) {
  const bySlug = new Map(catalog.map((vendor) => [vendor.slug, vendor]));
  return api.flatMap((row) => {
    const known = bySlug.get(row.slug);
    return known ? [known] : [];
  });
}
