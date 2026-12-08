import { CaretDownMark, CaretUpMark } from "@/components/marks";
import {
  AUDIENCE_LABELS,
  audienceChange,
  formatAudienceCount,
  listingAudienceEmptyCopy,
  type ListingAudienceReport,
} from "@/lib/listing-audience";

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

export function ListingAudiencePanel({
  report,
  voice = "your",
}: {
  report: ListingAudienceReport | null;
  /** Admin reads someone else's listing. Owners read their own. */
  voice?: "your" | "this";
}) {
  const title = voice === "this" ? "How this page is doing" : "How your page is doing";
  return (
    <section className="border border-border bg-card" aria-label={title}>
      <div className="border-b border-border px-4 py-3">
        <h2>{title}</h2>
        <p className="mt-1 text-base text-muted-foreground">
          Last 7 days compared with the 7 days before, and the last 30 days.
        </p>
      </div>
      {report == null ? (
        <p className="px-4 py-4 text-base text-muted-foreground">Page numbers aren’t available right now.</p>
      ) : report.empty ? (
        <p className="px-4 py-4 text-base text-muted-foreground">{listingAudienceEmptyCopy()}</p>
      ) : (
        <>
          <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 px-4 py-2 text-sm text-muted-foreground">
            <span>Last 7 days</span>
            <span>Last 30 days</span>
          </div>
          <ul>
            {report.metrics.map((row) => (
              <li
                key={row.metric}
                className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-4 border-t border-border px-4 py-3"
              >
                <div className="min-w-0">
                  <p className="text-base font-medium">{AUDIENCE_LABELS[row.metric]}</p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    <span className="type-nums text-foreground">{formatAudienceCount(row.last7)}</span>{" "}
                    <ChangeLine last7={row.last7} prev7={row.prev7} />
                  </p>
                </div>
                <p className="type-nums whitespace-nowrap text-right">{formatAudienceCount(row.last30)}</p>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
