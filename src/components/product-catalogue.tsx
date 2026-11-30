"use client";

import { useState } from "react";
import Link from "next/link";
import { ProductPhotoFrame } from "@/components/product-photo-frame";
import { countLabel } from "@/lib/format";
import { productsBrowseHref, type CatalogueSort } from "@/lib/product-browse-href";
import { cn } from "@/lib/utils";

const FIRST = 6;
const MORE = 9;

export type CatalogueCard = {
  term: string;
  slug: string;
  imageUrl: string | null;
  imageAlt: string | null;
};

export type AisleChoice = {
  id: string | null;
  label: string;
};

const SORTS: { id: CatalogueSort; label: string }[] = [
  { id: "featured", label: "Featured" },
  { id: "name", label: "A to Z" },
];

export function ProductCatalogue({
  pages,
  choices,
  aisle,
  sort,
  title,
  blurb,
  onSort,
}: {
  pages: CatalogueCard[];
  choices: AisleChoice[];
  aisle: string | null;
  sort: CatalogueSort;
  title: string;
  blurb: string;
  onSort: (sort: CatalogueSort) => void;
}) {
  const [shownWindow, setShownWindow] = useState({ aisle, sort, limit: FIRST });
  const limit = shownWindow.aisle === aisle && shownWindow.sort === sort ? shownWindow.limit : FIRST;
  const shown = pages.slice(0, limit);

  return (
    <section id="products" className="mt-12 border-t border-border pt-6">
      <div className="grid lg:grid-cols-[13rem_minmax(0,1fr)] lg:items-start lg:gap-8">
        <div className="min-w-0 lg:col-start-2">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
            <h2 id="catalogue-heading">{title}</h2>
            <label className="inline-flex items-baseline gap-1.5 text-sm text-muted-foreground">
              <span>Sort by</span>{" "}
              <select
                aria-label="Sort by"
                value={sort}
                onChange={(event) => onSort(event.target.value === "name" ? "name" : "featured")}
                className="bg-transparent font-medium text-foreground"
              >
                  {SORTS.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.label}
                    </option>
                  ))}
                </select>
            </label>
          </div>
          {blurb ? (
            <p className="mt-2 max-w-2xl text-base text-muted-foreground">{blurb}</p>
          ) : null}
          {shown.length ? (
            <ul className="mt-4 grid grid-cols-2 gap-3 xl:grid-cols-3">
              {shown.map((page) => (
                <li key={page.slug}>
                  <Link
                    href={`/find/${page.slug}`}
                    className="block h-full border border-border bg-card focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
                  >
                    <ProductPhotoFrame
                      name={page.term}
                      decorative
                      photo={
                        page.imageUrl
                          ? { url: page.imageUrl, alt: page.imageAlt ?? "" }
                          : null
                      }
                    />
                    <span className="block p-3">
                      <h3 className="sr-only">{page.term}</h3>
                      <span aria-hidden className="block text-base font-medium">
                        {page.term}
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-4 text-base text-muted-foreground">No products in that category.</p>
          )}
          <p className="mt-4 text-sm text-muted-foreground">
            {countLabel(pages.length, "product", "products")}
          </p>
          {limit < pages.length ? (
            <button
              type="button"
              onClick={() => setShownWindow({ aisle, sort, limit: limit + MORE })}
              className="mt-3 text-base font-medium hover:underline"
            >
              Show more
            </button>
          ) : null}
        </div>
        <nav
          aria-label="Browse by category"
          className="mt-8 flex flex-wrap gap-x-4 gap-y-2 lg:col-start-1 lg:row-start-1 lg:mt-0 lg:flex-col lg:gap-1"
        >
          {choices.map((choice) => {
            const active = aisle === choice.id;
            return (
              <Link
                key={choice.id ?? "all"}
                href={productsBrowseHref(choice.id, sort)}
                prefetch={false}
                scroll={false}
                aria-current={active ? "true" : undefined}
                className={cn(
                  "text-base hover:underline",
                  active ? "font-medium" : "text-muted-foreground",
                )}
              >
                {choice.label}
              </Link>
            );
          })}
        </nav>
      </div>
    </section>
  );
}
