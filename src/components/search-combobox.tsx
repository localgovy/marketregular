"use client";

import { useEffect, useId, useMemo, useRef, useState, type FocusEvent, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { TagMark } from "@/components/marks";
import { BuyAction } from "@/components/buy-action";
import { SearchField, type SearchFieldSize } from "@/components/search-field";
import { StallEmblem } from "@/components/stall-emblem";
import { SEARCH_LABEL, siteCopy } from "@/content/site-copy";
import { formatPrice } from "@/lib/format";
import type { HeaderSearchSuggestions } from "@/lib/header-search-rank";
import type { SuggestStatus } from "@/lib/use-suggestions";
import { cn } from "@/lib/utils";

const floor = siteCopy["/markets"];
const headerCopy = siteCopy["every page"].headerSearch;

const KIND_LABEL = {
  guide: floor.productGuides,
  product: floor.products,
  vendor: floor.vendors,
  market: floor.markets,
  post: "Posts",
} as const;

export type ComboboxKind = keyof typeof KIND_LABEL | "all";

export type ComboboxRow = {
  kind: ComboboxKind;
  href: string;
  name: string;
  detail: string | null;
  logoUrl: string | null;
  price: string | null;
  saleOffer: { href: string; label: "Buy" | "Reserve" } | null;
  onPick?: () => void;
};

export function headerSuggestionRows(
  suggestions: HeaderSearchSuggestions,
  query: string,
  options: { guides?: boolean; products?: boolean; vendors?: boolean; markets?: boolean; seeAllHref?: string | null } = {},
): ComboboxRow[] {
  const rows: ComboboxRow[] = [];
  const pushGuides = () => {
    if (options.guides === false) return;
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
    if (options.products === false) return;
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
  if (options.vendors !== false) {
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
  }
  if (options.markets !== false) {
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
  }
  if (options.seeAllHref && query.length >= 2) {
    rows.push({
      kind: "all",
      href: options.seeAllHref,
      name: headerCopy.seeAll,
      detail: null,
      logoUrl: null,
      price: null,
      saleOffer: null,
    });
  }
  return rows;
}

export function SearchCombobox({
  value,
  onChange,
  rows,
  status,
  onSubmit,
  onRetry,
  onClear,
  placeholder,
  size = "bar",
  joined = false,
  name = "q",
  action,
  method,
  submitLabel,
  submitClassName,
  className,
  fieldClassName,
  label = SEARCH_LABEL,
  enterSubmits = true,
  maxLength = 80,
}: {
  value: string;
  onChange: (value: string) => void;
  rows: ComboboxRow[];
  status: SuggestStatus;
  onSubmit: (query: string) => void;
  onRetry?: () => void;
  onClear?: () => void;
  placeholder?: string;
  size?: SearchFieldSize;
  joined?: boolean;
  name?: string;
  action?: string;
  method?: string;
  submitLabel?: string;
  submitClassName?: string;
  className?: string;
  fieldClassName?: string;
  label?: string;
  enterSubmits?: boolean;
  maxLength?: number;
}) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const keyboardMove = useRef(false);
  const listId = `${useId()}-results`;
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const query = value.trim();
  const showPanel = open && query.length >= 2;
  const pending = showPanel && status === "pending";
  const failed = showPanel && status === "failed";
  const ready = showPanel && status === "ready";
  const shown = useMemo(() => (ready ? rows : []), [ready, rows]);
  const hasMatches = shown.some((row) => row.kind !== "all");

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
    if (optionRect.top < panelTop) panel.scrollTop -= panelTop - optionRect.top;
    else if (optionRect.bottom > panelTop + panel.clientHeight) {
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

  function pick(row: ComboboxRow) {
    closePanel();
    if (row.onPick) {
      row.onPick();
      return;
    }
    router.push(row.href);
  }

  function onFormFocus(event: FocusEvent<HTMLFormElement>) {
    const target = event.target;
    if (!(target instanceof HTMLInputElement) || target.name !== name) return;
    if (status === "failed") onRetry?.();
    if (target.value.trim().length >= 2) setOpen(true);
  }

  function onFormBlur(event: FocusEvent<HTMLFormElement>) {
    const next = event.relatedTarget;
    if (next instanceof Node && event.currentTarget.contains(next)) return;
    closePanel();
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    closePanel();
    onSubmit(query);
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") {
      if (!showPanel) return;
      event.preventDefault();
      closePanel();
      return;
    }
    if (!showPanel || shown.length === 0) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      keyboardMove.current = true;
      setActiveIndex((index) => (index + 1) % shown.length);
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      keyboardMove.current = true;
      setActiveIndex((index) => (index < 0 ? 0 : index === 0 ? shown.length - 1 : index - 1));
      return;
    }
    if (event.key !== "Enter") return;
    if (activeIndex < 0) {
      if (!enterSubmits) {
        event.preventDefault();
        closePanel();
      }
      return;
    }
    const row = shown[activeIndex];
    if (!row) return;
    event.preventDefault();
    pick(row);
  }

  return (
    <form
      ref={formRef}
      action={action}
      method={method}
      role="search"
      onSubmit={handleSubmit}
      onFocus={onFormFocus}
      onBlur={onFormBlur}
      className={cn("relative z-20 w-full min-w-0", className)}
    >
      <div className={cn("flex min-w-0 items-stretch", fieldClassName)}>
        <SearchField
          name={name}
          maxLength={maxLength}
          value={value}
          onChange={(next) => {
            onChange(next.slice(0, maxLength));
            setActiveIndex(-1);
            setOpen(next.trim().length >= 2);
          }}
          onMouseDown={() => {
            if (status === "failed") onRetry?.();
            if (value.trim().length >= 2) setOpen(true);
          }}
          onKeyDown={onKeyDown}
          onClear={onClear}
          size={size}
          joined={joined}
          role="combobox"
          aria-label={label}
          aria-autocomplete="list"
          aria-expanded={showPanel}
          aria-controls={showPanel && shown.length > 0 ? listId : undefined}
          aria-activedescendant={showPanel && activeIndex >= 0 ? optionId(activeIndex) : undefined}
          placeholder={placeholder}
        />
        {submitLabel ? (
          <button type="submit" className={submitClassName}>
            {submitLabel}
          </button>
        ) : null}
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
          {shown.length > 0 ? (
            <div id={listId} role="listbox" aria-label={label}>
              {shown.map((row, index) => {
                const showLabel = row.kind !== "all" && shown[index - 1]?.kind !== row.kind;
                const active = index === activeIndex;
                return (
                  <div key={`${row.kind}-${row.href}-${index}`}>
                    {showLabel && row.kind !== "all" ? (
                      <p className="border-b border-border px-3 py-2 text-sm font-medium">{KIND_LABEL[row.kind]}</p>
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
                          active ? "bg-secondary shadow-[inset_3px_0_0_0_var(--primary)]" : "hover:bg-secondary",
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
                            {row.detail ? <span className="block text-sm text-muted-foreground">{row.detail}</span> : null}
                          </span>
                        </Link>
                        <span className="flex flex-col items-end gap-1">
                          {row.price ? <span className="type-nums text-sm whitespace-nowrap">{row.price}</span> : null}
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
                        handlesPick={Boolean(row.onPick)}
                        onPick={() => {
                          if (row.onPick) {
                            closePanel();
                            row.onPick();
                            return;
                          }
                          closePanel();
                        }}
                      >
                        {row.kind === "all" ? (
                          row.name
                        ) : (
                          <>
                            {row.kind === "guide" || row.kind === "post" ? (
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
                              {row.detail ? <span className="block text-sm text-muted-foreground">{row.detail}</span> : null}
                            </span>
                            {row.price ? <span className="type-nums text-sm whitespace-nowrap">{row.price}</span> : null}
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
  handlesPick,
  onHover,
  onPick,
  children,
}: {
  id: string;
  href: string;
  active: boolean;
  seeAll: boolean;
  handlesPick: boolean;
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
      onClick={(event) => {
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        onPick();
        if (handlesPick || href.startsWith("#")) event.preventDefault();
      }}
      className={cn(
        "outline-none",
        seeAll
          ? "block border-t border-border px-3 py-2 text-sm font-medium"
          : "grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 px-3 py-2",
        active ? "bg-secondary shadow-[inset_3px_0_0_0_var(--primary)]" : "hover:bg-secondary",
      )}
    >
      {children}
    </Link>
  );
}
