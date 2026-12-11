import Link from "next/link";
import {
  parseProductSearchPreviewState,
  type ProductSearchPreviewState,
} from "@/app/preview/_lib/product-search-preview";

const STATES: { id: ProductSearchPreviewState; label: string; marketOnly?: boolean }[] = [
  { id: "sample", label: "Sample" },
  { id: "empty", label: "Empty" },
  { id: "unavailable", label: "Unavailable" },
  { id: "draft", label: "Draft" },
  { id: "staff", label: "Staff wording", marketOnly: true },
];

export function productSearchPreviewHref(
  desk: "market" | "vendor",
  state: ProductSearchPreviewState,
  view?: "analytics" | "find",
) {
  const path = `/preview/product-search/${desk}`;
  const kept = desk === "vendor" && state === "staff" ? "sample" : state;
  const params = new URLSearchParams();
  if (kept !== "sample") params.set("state", kept);
  if (view === "analytics" && kept !== "staff") params.set("view", "analytics");
  if (view === "find" && desk === "market" && kept !== "staff") params.set("view", "find");
  const query = params.toString();
  return query ? `${path}?${query}` : path;
}

export function ProductSearchPreviewBar({
  desk,
  state,
  view,
}: {
  desk: "market" | "vendor";
  state: ProductSearchPreviewState;
  /** Keeps Analytics or Find vendors selected while the sample switches. */
  view?: "analytics" | "find";
}) {
  const states = STATES.filter((item) => desk === "market" || !item.marketOnly);
  return (
    <div className="border-b-2 border-board bg-board text-chalk">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-4 py-2 sm:px-6">
        <p className="text-sm font-medium">Product search preview. Nothing here is saved.</p>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
          {(["market", "vendor"] as const).map((item) => (
            <Link
              key={item}
              href={productSearchPreviewHref(item, state, view)}
              aria-current={item === desk ? "page" : undefined}
              className={item === desk ? "underline underline-offset-4" : "text-chalk/80 hover:text-chalk hover:underline"}
            >
              {item === "market" ? "Market" : "Vendor"}
            </Link>
          ))}
          {states.map((item) => (
            <Link
              key={item.id}
              href={productSearchPreviewHref(desk, item.id, view)}
              aria-current={item.id === state ? "page" : undefined}
              className={item.id === state ? "underline underline-offset-4" : "text-chalk/80 hover:text-chalk hover:underline"}
            >
              {item.label}
            </Link>
          ))}
        </div>
      </div>
    </div>
  );
}

export function productSearchPreviewState(value: string | undefined, desk: "market" | "vendor") {
  return parseProductSearchPreviewState(value, desk);
}
