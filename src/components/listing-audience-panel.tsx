import { CaretDownMark, CaretUpMark } from "@/components/marks";
import {
  AUDIENCE_LABELS,
  LISTING_AUDIENCE_LEDE,
  audienceChange,
  formatAudienceCount,
  listingAudienceDraftCopy,
  listingAudienceEmptyCopy,
  listingAudienceTitle,
  visibleAudienceMetrics,
  type AudienceChannels,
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

export function ListingAudiencePanel({
  report,
  voice = "your",
  name,
  published = true,
  channels,
}: {
  report: ListingAudienceReport | null;
  /** Admin reads someone else's listing. Owners read their own. */
  voice?: "your" | "this";
  /** Admin titles use the listing name. */
  name?: string | null;
  /** Draft listings are not on the public site, so new visits are not counted. */
  published?: boolean;
  channels: AudienceChannels;
}) {
  const title = listingAudienceTitle(voice, name);
  const rows = report && !report.empty ? visibleAudienceMetrics(report.metrics, channels) : [];
  const showRows = rows.length > 0;
  const showEmpty = report != null && report.empty && published;
  return (
    <section className="border border-border bg-card" aria-label={title}>
      <div className={showRows || showEmpty || report == null ? "border-b border-border px-4 py-3" : "px-4 py-3"}>
        <h2>{title}</h2>
        <p className="mt-1 text-base text-muted-foreground">{LISTING_AUDIENCE_LEDE}</p>
        {published ? null : (
          <p className="mt-2 text-base text-muted-foreground">{listingAudienceDraftCopy()}</p>
        )}
      </div>
      {report == null ? (
        <p className="px-4 py-4 text-base text-muted-foreground">Page numbers aren’t available right now.</p>
      ) : showEmpty ? (
        <p className="px-4 py-4 text-base text-muted-foreground">{listingAudienceEmptyCopy(voice)}</p>
      ) : showRows ? (
        <ul className="grid grid-cols-[minmax(0,1fr)_auto_auto] gap-x-4 px-4">
          <li className="col-span-3 grid grid-cols-subgrid items-end py-2 text-sm text-muted-foreground">
            <span />
            <span className="text-right">Last 7 days</span>
            <span className="text-right">Last 30 days</span>
          </li>
          {rows.map((row) => (
            <li
              key={row.metric}
              className="col-span-3 grid grid-cols-subgrid items-start border-t border-border py-3"
            >
              <p className="min-w-0 text-base font-medium">{AUDIENCE_LABELS[row.metric]}</p>
              <WeekCell last7={row.last7} prev7={row.prev7} />
              <p className="type-nums text-base whitespace-nowrap text-right">{formatAudienceCount(row.last30)}</p>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
