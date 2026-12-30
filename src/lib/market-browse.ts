export type MarketBrowseView = "products" | "vendors" | "hours" | "reviews";

export type MarketBrowseState = {
  view: MarketBrowseView;
  q: string;
  cat: string | null;
  day: string;
  sort: "ranked" | "name" | "low" | "high";
};

const VIEWS = new Set<MarketBrowseView>(["products", "vendors", "hours", "reviews"]);
const SORTS = new Set(["ranked", "name", "low", "high"]);

export function readMarketBrowse(search: string, fallbackView: MarketBrowseView): MarketBrowseState {
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const viewRaw = params.get("view");
  const view = viewRaw && VIEWS.has(viewRaw as MarketBrowseView) ? (viewRaw as MarketBrowseView) : fallbackView;
  const sortRaw = params.get("sort") ?? "ranked";
  return {
    view,
    q: (params.get("q") ?? "").slice(0, 80),
    cat: params.get("cat"),
    day: params.get("day") || "all",
    sort: SORTS.has(sortRaw) ? (sortRaw as MarketBrowseState["sort"]) : "ranked",
  };
}

export function marketBrowseSearch(state: MarketBrowseState) {
  const params = new URLSearchParams();
  if (state.view !== "products") params.set("view", state.view);
  if (state.q) params.set("q", state.q);
  if (state.cat) params.set("cat", state.cat);
  if (state.day !== "all") params.set("day", state.day);
  if (state.sort !== "ranked") params.set("sort", state.sort);
  const text = params.toString();
  return text ? `?${text}` : "";
}

export function mergeProductPages<T extends { id: string }>(current: T[], incoming: T[]) {
  const seen = new Set(current.map((item) => item.id));
  return [...current, ...incoming.filter((item) => !seen.has(item.id))];
}

export async function loadNextPages<T extends { id: string; cursor?: string | null }>(
  shown: T[],
  cursor: string | null,
  fetchPage: (after: string | null) => Promise<T[]>,
) {
  let next = shown;
  let after = cursor;
  for (let request = 0; request < 3; request += 1) {
    const page = await fetchPage(after);
    const before = next.length;
    next = mergeProductPages(next, page);
    if (next.length - shown.length >= 24 || page.length < 24) {
      const items = next.slice(0, shown.length + 24);
      return { items, added: items.length - shown.length };
    }
    after = page.at(-1)?.cursor ?? after;
    if (next.length === before && page.length < 24) break;
  }
  return { items: next, added: next.length - shown.length };
}
