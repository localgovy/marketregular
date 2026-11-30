export type CatalogueSort = "featured" | "name";

export function parseCatalogueSort(value: string | undefined): CatalogueSort {
  return value === "name" ? "name" : "featured";
}

/** Aisle and sort stay in the URL. Featured is the default and is omitted. */
export function productsBrowsePath(aisle: string | null, sort: CatalogueSort) {
  const params = new URLSearchParams();
  if (aisle) params.set("aisle", aisle);
  if (sort === "name") params.set("sort", "name");
  const query = params.toString();
  return query ? `/products?${query}` : "/products";
}

/** Public products URL for a category. The catalogue scrolls to its heading. */
export function productsBrowseHref(aisle: string | null, sort: CatalogueSort) {
  return productsBrowsePath(aisle, sort);
}

/** A products URL whose only filters are aisle and sort. */
export function isCatalogueBrowseUrl(url: URL) {
  if (url.pathname !== "/products") return false;
  for (const key of url.searchParams.keys()) {
    if (key !== "aisle" && key !== "sort") return false;
  }
  return true;
}
