"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { headerSuggestionRows, SearchCombobox } from "@/components/search-combobox";
import { buttonVariants } from "@/components/ui/button";
import {
  HEADER_SEARCH_PLACEHOLDER,
  HEADER_SEARCH_PLACEHOLDER_SHORT,
} from "@/content/site-copy";
import type { HeaderSearchSuggestions } from "@/lib/header-search-rank";
import { marketsHref } from "@/lib/find-paths";
import { useSuggestions } from "@/lib/use-suggestions";
import { cn } from "@/lib/utils";

const HEADER_SEARCH_MQ = "(min-width: 1024px)";

const EMPTY_SUGGESTIONS: HeaderSearchSuggestions = {
  guides: [],
  products: [],
  vendors: [],
  markets: [],
  productsFirst: false,
};

function headerSearchPlaceholder(compact: boolean) {
  return compact ? HEADER_SEARCH_PLACEHOLDER_SHORT : HEADER_SEARCH_PLACEHOLDER;
}

function useCompactHeaderSearch() {
  return useSyncExternalStore(
    (onStoreChange) => {
      const query = window.matchMedia(HEADER_SEARCH_MQ);
      query.addEventListener("change", onStoreChange);
      return () => query.removeEventListener("change", onStoreChange);
    },
    () => window.matchMedia(HEADER_SEARCH_MQ).matches,
    () => false,
  );
}

export function HeaderSearch({
  className,
  initialQuery = "",
  placeholder,
}: {
  className?: string;
  initialQuery?: string;
  placeholder?: string;
}) {
  const compact = useCompactHeaderSearch();
  const hint = placeholder ?? headerSearchPlaceholder(compact);
  const router = useRouter();
  const [q, setQ] = useState(() => initialQuery.slice(0, 80));
  const suggestions = useSuggestions("/api/suggest", q, EMPTY_SUGGESTIONS);
  const query = q.trim();
  const rows = useMemo(
    () =>
      suggestions.status === "ready"
        ? headerSuggestionRows(suggestions.data, query, { seeAllHref: marketsHref({ q: query }) })
        : [],
    [query, suggestions.data, suggestions.status],
  );

  return (
    <SearchCombobox
      className={cn(className)}
      fieldClassName="rounded-[2px] border border-[#cfc6b6] bg-receipt shadow-[inset_0_1px_0_#fff] focus-within:border-primary focus-within:ring-3 focus-within:ring-primary/20"
      value={q}
      onChange={setQ}
      rows={rows}
      status={suggestions.status}
      onRetry={suggestions.retry}
      onSubmit={(next) => router.push(marketsHref({ q: next }))}
      placeholder={hint}
      size="bar"
      joined
      action="/markets"
      submitLabel="Find"
      submitClassName={cn(buttonVariants(), "h-10 shrink-0 self-stretch rounded-none px-3 lg:h-11 max-lg:sr-only")}
    />
  );
}
