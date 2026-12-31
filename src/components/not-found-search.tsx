"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { headerSuggestionRows, SearchCombobox } from "@/components/search-combobox";
import { SEARCH_LABEL, SEARCH_PLACEHOLDER } from "@/content/site-copy";
import type { HeaderSearchSuggestions } from "@/lib/header-search-rank";
import { marketsHref } from "@/lib/find-paths";
import { useSuggestions } from "@/lib/use-suggestions";

const EMPTY_SUGGESTIONS: HeaderSearchSuggestions = {
  guides: [],
  products: [],
  vendors: [],
  markets: [],
  productsFirst: false,
};

export function NotFoundSearch() {
  const router = useRouter();
  const [q, setQ] = useState("");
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
    <div className="mt-8">
      <SearchCombobox
        value={q}
        onChange={setQ}
        rows={rows}
        status={suggestions.status}
        onRetry={suggestions.retry}
        onSubmit={(next) => router.push(marketsHref({ q: next }))}
        placeholder={SEARCH_PLACEHOLDER}
        label={SEARCH_LABEL}
        action="/markets"
        size="page"
      />
    </div>
  );
}
