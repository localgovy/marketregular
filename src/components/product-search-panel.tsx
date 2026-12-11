import { CaretDownMark, CaretUpMark } from "@/components/marks";
import { audienceChange, formatAudienceCount } from "@/lib/listing-audience";
import {
  PRODUCT_SEARCH_UNLISTED,
  PRODUCT_SEARCH_UNMATCHED,
  productSearchDraftCopy,
  productSearchEmptyCopy,
  productSearchHasUnlisted,
  productSearchLede,
  productSearchTitle,
  productSearchUnavailableCopy,
  visibleProductSearchPhrases,
  type ProductSearchPhrase,
  type ProductSearchReport,
} from "@/lib/product-search-analytics";

function ChangeLine({ last7, prev7 }: { last7: number; prev7: number }) {
  const direction = audienceChange(last7, prev7);
  const prior = <span className="type-nums">{formatAudienceCount(prev7)}</span>;
  if (direction === "up") {
    return (
      <>
        <CaretUpMark size="control" aria-hidden className="mx-0.5 inline-block align-text-bottom text-primary" />
        up from {prior}
      </>
    );
  }
  if (direction === "down") {
    return (
      <>
        <CaretDownMark size="control" aria-hidden className="mx-0.5 inline-block align-text-bottom text-muted-foreground" />
        down from {prior}
      </>
    );
  }
  return <>same as {prior}</>;
}

function WeekCell({ last7, prev7 }: { last7: number; prev7: number }) {
  if (last7 === 0 && prev7 === 0) {
    return <p className="text-right text-sm text-muted-foreground">None in the last 7 days</p>;
  }
  return (
    <div className="text-right">
      <p className="type-nums text-base">{formatAudienceCount(last7)}</p>
      <p className="text-sm text-muted-foreground">
        <ChangeLine last7={last7} prev7={prev7} />
      </p>
    </div>
  );
}

function CountRow({ label, row }: { label: string; row: ProductSearchPhrase | { last7: number; prev7: number; last30: number } }) {
  return (
    <li className="col-span-3 grid grid-cols-subgrid items-start border-t border-border py-3">
      <p className="min-w-0 text-base font-medium break-words">{label}</p>
      <WeekCell last7={row.last7} prev7={row.prev7} />
      <p className="type-nums text-base whitespace-nowrap text-right">{formatAudienceCount(row.last30)}</p>
    </li>
  );
}

export function ProductSearchPanel({
  report,
  kind,
  voice = "your",
  name,
  published = true,
}: {
  report: ProductSearchReport | null;
  kind: "market" | "vendor";
  /** Admin reads someone else's listing. Owners read their own. */
  voice?: "your" | "this";
  /** Admin titles use the listing name. */
  name?: string | null;
  /** Draft listings are not on the public site, so new searches are not counted. */
  published?: boolean;
}) {
  const title = productSearchTitle(voice, name);
  const phrases = report && !report.empty ? visibleProductSearchPhrases(report.phrases) : [];
  const unmatched =
    report && !report.empty && kind === "market" ? visibleProductSearchPhrases(report.unmatched ?? []) : [];
  const showRows = report != null && !report.empty && published;
  const showEmpty = report != null && report.empty && published;
  const unlisted = showRows && report != null && productSearchHasUnlisted(report.searches, [...phrases, ...unmatched]);
  return (
    <section className="border border-border bg-card" aria-label={title}>
      <div className={showRows || showEmpty || report == null ? "border-b border-border px-4 py-3" : "px-4 py-3"}>
        <h2>{title}</h2>
        <p className="mt-1 text-base text-muted-foreground">{productSearchLede(kind, voice)}</p>
        {published ? null : (
          <p className="mt-2 text-base text-muted-foreground">{productSearchDraftCopy()}</p>
        )}
      </div>
      {report == null ? (
        <p className="px-4 py-4 text-base text-muted-foreground">{productSearchUnavailableCopy()}</p>
      ) : showEmpty ? (
        <p className="px-4 py-4 text-base text-muted-foreground">{productSearchEmptyCopy()}</p>
      ) : showRows ? (
        <ul className="grid grid-cols-[minmax(0,1fr)_auto_auto] gap-x-4 px-4">
          <li className="col-span-3 grid grid-cols-subgrid items-end py-2 text-sm text-muted-foreground">
            <span />
            <span className="text-right">Last 7 days</span>
            <span className="text-right">Last 30 days</span>
          </li>
          <CountRow label="Searches" row={report.searches} />
          {phrases.map((row) => (
            <CountRow key={row.phrase} label={row.phrase} row={row} />
          ))}
          {unlisted ? (
            <li className="col-span-3 border-t border-border py-3 text-sm text-muted-foreground">{PRODUCT_SEARCH_UNLISTED}</li>
          ) : null}
          {unmatched.length > 0 ? (
            <li className="col-span-3 border-t border-border pt-4 pb-1">
              <h3>{PRODUCT_SEARCH_UNMATCHED}</h3>
            </li>
          ) : null}
          {unmatched.map((row) => (
            <CountRow key={row.phrase} label={row.phrase} row={row} />
          ))}
        </ul>
      ) : null}
    </section>
  );
}
