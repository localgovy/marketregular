"use client";

import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type FocusEvent, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  suggestHeaderSearch,
  type HeaderSearchSuggestions,
} from "@/app/actions/directory";
import { TagMark } from "@/components/marks";
import { BuyAction } from "@/components/buy-action";
import { SearchField } from "@/components/search-field";
import { StallEmblem } from "@/components/stall-emblem";
import { buttonVariants } from "@/components/ui/button";
import {
  HEADER_SEARCH_PLACEHOLDER,
  HEADER_SEARCH_PLACEHOLDER_SHORT,
  SEARCH_LABEL,
  siteCopy,
} from "@/content/site-copy";
import { formatPrice } from "@/lib/format";
import { marketsHref } from "@/lib/find-paths";
import { cn } from "@/lib/utils";

const HEADER_SEARCH_MQ = "(min-width: 1024px)";
const floor = siteCopy["/markets"];
const headerCopy = siteCopy["every page"].headerSearch;

const EMPTY_SUGGESTIONS: HeaderSearchSuggestions = {
  guides: [],
  products: [],
  vendors: [],
  markets: [],
  productsFirst: false,
};

const KIND_LABEL = {
  guide: floor.productGuides,
  product: floor.products,
  vendor: floor.vendors,
  market: floor.markets,
} as const;

type ResultKind = keyof typeof KIND_LABEL | "all";

type ResultRow = {
  kind: ResultKind;
  href: string;
  name: string;
  detail: string | null;
  logoUrl: string | null;
  price: string | null;
  saleOffer: { href: string; label: "Buy" | "Reserve" } | null;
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

function suggestionRows(suggestions: HeaderSearchSuggestions, query: string): ResultRow[] {
  const rows: ResultRow[] = [];
  const pushGuides = () => {
    for (const guide of suggestions.guides) {
      rows.push({
        kind: "guide",
        href: guide.href,
        name: guide.name,
        detail: floor.everyVendor,
        logoUrl: null,
        price: null,
        saleOffer: null,
      });
    }
  };
  const pushProducts = () => {
    for (const hit of suggestions.products) {
      rows.push({
        kind: "product",
        href: hit.href,
        name: hit.name,
        detail: hit.detail,
        logoUrl: hit.logoUrl,
        price: formatPrice(hit.priceCents),
        saleOffer: hit.saleOffer ?? null,
      });
    }
  };
  if (suggestions.productsFirst) {
    pushProducts();
    pushGuides();
  } else {
    pushGuides();
    pushProducts();
  }
  for (const hit of suggestions.vendors) {
    rows.push({
      kind: "vendor",
      href: hit.href,
      name: hit.name,
      detail: hit.detail,
      logoUrl: hit.logoUrl,
      price: null,
      saleOffer: null,
    });
  }
  for (const hit of suggestions.markets) {
    rows.push({
      kind: "market",
      href: hit.href,
      name: hit.name,
      detail: hit.detail,
      logoUrl: hit.logoUrl,
      price: null,
      saleOffer: null,
    });
  }
  if (query.length >= 2) {
    rows.push({
      kind: "all",
      href: marketsHref({ q: query }),
      name: headerCopy.seeAll,
      detail: null,
      logoUrl: null,
      price: null,
      saleOffer: null,
    });
  }
  return rows;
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
  const formRef = useRef<HTMLFormElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const keyboardMove = useRef(false);
  const listId = `${useId()}-results`;
  const [q, setQ] = useState(() => initialQuery.slice(0, 80));
  const [open, setOpen] = useState(false);
  const [settled, setSettled] = useState("");
  const [failedQuery, setFailedQuery] = useState("");
  const [suggestions, setSuggestions] = useState<HeaderSearchSuggestions>(EMPTY_SUGGESTIONS);
  const [activeIndex, setActiveIndex] = useState(-1);

  const query = q.trim();
  const showPanel = open && query.length >= 2;
  const ready = settled === query;
  const pending = showPanel && !ready;
  const failed = ready && failedQuery === query;
  const rows = useMemo(
    () => (ready ? suggestionRows(suggestions, query) : []),
    [ready, suggestions, query],
  );
  const hasMatches =
    ready &&
    suggestions.guides.length +
      suggestions.products.length +
      suggestions.vendors.length +
      suggestions.markets.length >
      0;

  useEffect(() => {
    if (!showPanel || settled === query) return;
    let cancelled = false;
    // A burst of letters is one search. Each letter used to start its own read,
    // and the last letter waited behind the ones still running.
    const id = window.setTimeout(() => {
      void suggestHeaderSearch(query)
        .then((next) => {
          if (cancelled) return;
          setSuggestions(next);
          setFailedQuery("");
          setSettled(query);
          setActiveIndex(-1);
        })
        .catch(() => {
          if (cancelled) return;
          setSuggestions(EMPTY_SUGGESTIONS);
          setFailedQuery(query);
          setSettled(query);
          setActiveIndex(-1);
        });
    }, 40);
    return () => {
      cancelled = true;
      window.clearTimeout(id);
    };
  }, [query, settled, showPanel]);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: PointerEvent) {
      const target = event.target;
      if (!(target instanceof Node) || formRef.current?.contains(target)) return;
      setOpen(false);
      setActiveIndex(-1);
    }
    function onClose() {
      setOpen(false);
      setActiveIndex(-1);
    }
    document.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("mr-close-header-search", onClose);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("mr-close-header-search", onClose);
    };
  }, [open]);

  useEffect(() => {
    if (!keyboardMove.current || !showPanel || activeIndex < 0) return;
    keyboardMove.current = false;
    const panel = panelRef.current;
    const option = document.getElementById(`${listId}-option-${activeIndex}`);
    if (!panel || !option) return;
    const panelTop = panel.getBoundingClientRect().top;
    const optionRect = option.getBoundingClientRect();
    if (optionRect.top < panelTop) {
      panel.scrollTop -= panelTop - optionRect.top;
    } else if (optionRect.bottom > panelTop + panel.clientHeight) {
      panel.scrollTop += optionRect.bottom - (panelTop + panel.clientHeight);
    }
  }, [activeIndex, listId, showPanel]);

  function optionId(index: number) {
    return `${listId}-option-${index}`;
  }

  function closePanel() {
    setOpen(false);
    setActiveIndex(-1);
  }

  function onQueryChange(next: string) {
    const value = next.slice(0, 80);
    setQ(value);
    setActiveIndex(-1);
    setOpen(value.trim().length >= 2);
  }

  function retryFailed(value: string) {
    const next = value.trim();
    if (!next || next !== failedQuery) return;
    setFailedQuery("");
    setSettled("");
  }

  function onFormFocus(event: FocusEvent<HTMLFormElement>) {
    const target = event.target;
    if (!(target instanceof HTMLInputElement) || target.name !== "q") return;
    retryFailed(target.value);
    if (target.value.trim().length >= 2) setOpen(true);
  }

  function onFormBlur(event: FocusEvent<HTMLFormElement>) {
    const next = event.relatedTarget;
    if (next instanceof Node && event.currentTarget.contains(next)) return;
    closePanel();
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    closePanel();
    router.push(marketsHref({ q: query }));
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") {
      if (!showPanel) return;
      event.preventDefault();
      closePanel();
      return;
    }
    if (!showPanel || rows.length === 0) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      keyboardMove.current = true;
      setActiveIndex((index) => (index + 1) % rows.length);
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      keyboardMove.current = true;
      setActiveIndex((index) => (index < 0 ? 0 : index === 0 ? rows.length - 1 : index - 1));
      return;
    }
    if (event.key !== "Enter" || activeIndex < 0) return;
    const row = rows[activeIndex];
    if (!row) return;
    event.preventDefault();
    closePanel();
    router.push(row.href);
  }

  return (
    <form
      ref={formRef}
      action="/markets"
      role="search"
      onSubmit={onSubmit}
      onFocus={onFormFocus}
      onBlur={onFormBlur}
      className={cn("relative z-20 min-w-0", className)}
    >
      <div className="flex min-w-0 items-stretch rounded-[2px] border border-[#cfc6b6] bg-receipt shadow-[inset_0_1px_0_#fff] focus-within:border-primary focus-within:ring-3 focus-within:ring-primary/20">
        <SearchField
          name="q"
          maxLength={80}
          value={q}
          onChange={onQueryChange}
          onMouseDown={() => {
            retryFailed(q);
            if (q.trim().length >= 2) setOpen(true);
          }}
          onKeyDown={onKeyDown}
          size="bar"
          joined
          role="combobox"
          aria-label={SEARCH_LABEL}
          aria-autocomplete="list"
          aria-expanded={showPanel}
          aria-controls={showPanel && rows.length > 0 ? listId : undefined}
          aria-activedescendant={showPanel && activeIndex >= 0 ? optionId(activeIndex) : undefined}
          placeholder={hint}
        />
        <button
          type="submit"
          className={cn(
            buttonVariants(),
            "h-10 shrink-0 self-stretch rounded-none px-3 lg:h-11 max-lg:sr-only",
          )}
        >
          Find
        </button>
      </div>
      {showPanel ? (
        <div
          ref={panelRef}
          className="absolute inset-x-0 top-full z-30 mt-2 max-h-[min(28rem,calc(100dvh-8rem))] overflow-y-auto bg-card text-foreground ring-1 ring-board"
          onMouseDown={(event) => event.preventDefault()}
        >
          {hasMatches ? null : (
            <p className="px-3 py-3 text-sm text-muted-foreground" aria-live="polite">
              {pending ? headerCopy.searching : failed ? headerCopy.failed : floor.nothingMatches}
            </p>
          )}
          {rows.length > 0 ? (
          <div id={listId} role="listbox" aria-label={SEARCH_LABEL}>
            {rows.map((row, index) => {
              const showLabel = row.kind !== "all" && rows[index - 1]?.kind !== row.kind;
              const active = index === activeIndex;
              return (
                <div key={`${row.kind}-${row.href}-${index}`}>
                  {showLabel && row.kind !== "all" ? (
                    <p className="border-b border-border px-3 py-2 text-sm font-medium">
                      {KIND_LABEL[row.kind]}
                    </p>
                  ) : null}
                  {row.saleOffer ? (
                    <div
                      id={optionId(index)}
                      role="option"
                      aria-selected={active}
                      onMouseEnter={() => {
                        keyboardMove.current = false;
                        setActiveIndex(index);
                      }}
                      className={cn(
                        "grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 px-3 py-2 outline-none",
                        active
                          ? "bg-secondary shadow-[inset_3px_0_0_0_var(--primary)]"
                          : "hover:bg-secondary",
                      )}
                    >
                      <Link
                        href={row.href}
                        prefetch={false}
                        onClick={closePanel}
                        className="col-span-2 grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3"
                      >
                        <StallEmblem src={row.logoUrl} name={row.name} kind="vendor" size="sm" />
                        <span className="min-w-0">
                          <span className="block text-base font-medium">{row.name}</span>
                          {row.detail ? (
                            <span className="block text-sm text-muted-foreground">{row.detail}</span>
                          ) : null}
                        </span>
                      </Link>
                      <span className="flex flex-col items-end gap-1">
                        {row.price ? (
                          <span className="type-nums text-sm whitespace-nowrap">{row.price}</span>
                        ) : null}
                        <BuyAction offer={row.saleOffer} name={row.name ?? "item"} />
                      </span>
                    </div>
                  ) : (
                  <ResultLink
                    id={optionId(index)}
                    href={row.href}
                    active={active}
                    seeAll={row.kind === "all"}
                    onHover={() => {
                      keyboardMove.current = false;
                      setActiveIndex(index);
                    }}
                    onPick={closePanel}
                  >
                    {row.kind === "all" ? (
                      row.name
                    ) : (
                      <>
                        {row.kind === "guide" ? (
                          <span className="flex size-8 items-center justify-center text-primary">
                            <TagMark size="row" />
                          </span>
                        ) : (
                          <StallEmblem
                            src={row.logoUrl}
                            name={row.name}
                            kind={row.kind === "market" ? "market" : "vendor"}
                            size="sm"
                          />
                        )}
                        <span className="min-w-0">
                          <span className="block text-base font-medium">{row.name}</span>
                          {row.detail ? (
                            <span className="block text-sm text-muted-foreground">{row.detail}</span>
                          ) : null}
                        </span>
                        {row.price ? (
                          <span className="type-nums text-sm whitespace-nowrap">{row.price}</span>
                        ) : null}
                      </>
                    )}
                  </ResultLink>
                  )}
                </div>
              );
            })}
          </div>
          ) : null}
        </div>
      ) : null}
    </form>
  );
}

function ResultLink({
  id,
  href,
  active,
  seeAll,
  onHover,
  onPick,
  children,
}: {
  id: string;
  href: string;
  active: boolean;
  seeAll: boolean;
  onHover: () => void;
  onPick: () => void;
  children: ReactNode;
}) {
  return (
    <Link
      id={id}
      href={href}
      role="option"
      aria-selected={active}
      prefetch={false}
      onMouseEnter={onHover}
      onClick={onPick}
      className={cn(
        "outline-none",
        seeAll
          ? "block border-t border-border px-3 py-2 text-sm font-medium"
          : "grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 px-3 py-2",
        active
          ? "bg-secondary shadow-[inset_3px_0_0_0_var(--primary)]"
          : "hover:bg-secondary",
      )}
    >
      {children}
    </Link>
  );
}
