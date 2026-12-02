import { HomePanel } from "@/components/home-panel";
import { VendorTodayItem, VendorWeekItem } from "@/components/home-vendors-item";
import { VendorsTodayMore } from "@/components/home-vendors-more";
import { CrateMark, RosetteMark } from "@/components/marks";
import { NowLabel } from "@/components/now-label";
import { TODAY_STALL_CAP, type VendorTodayRow, type VendorWeekPick } from "@/lib/vendor-week";

export function VendorsTodayPanel({ rows, nowIso }: { rows: VendorTodayRow[]; nowIso: string }) {
  const first = rows.slice(0, TODAY_STALL_CAP);
  const capped = rows.length > first.length;

  return (
    <HomePanel
      id="vendors-today"
      place="rail"
      tone="vendors"
      icon={CrateMark}
      kicker="Vendors at market"
      title="Vendors today"
      how={
        <>
          Tap a vendor for the menu.
          <span className="mt-2 flex flex-wrap items-center gap-2">
            <NowLabel>Selling now</NowLabel>
            <span>Selling this minute.</span>
          </span>
        </>
      }
      action={<span>{rows.length} listed</span>}
    >
      {rows.length ? (
        <ul className="ring-1 ring-border">
          {first.map((row) => (
            <VendorTodayItem key={`${row.vendorSlug}-${row.marketSlug}`} row={row} />
          ))}
          {capped ? (
            <VendorsTodayMore remaining={rows.length - first.length} nowIso={nowIso} />
          ) : null}
        </ul>
      ) : (
        <p className="text-sm leading-relaxed text-muted-foreground">
          No vendors are still selling today. See this week&apos;s markets above.
        </p>
      )}
    </HomePanel>
  );
}

export function VendorsWeekPanel({ picks }: { picks: VendorWeekPick[] }) {
  return (
    <HomePanel
      id="vendors-week"
      place="rail"
      tone="menus"
      icon={RosetteMark}
      kicker="This week's vendors"
      title="Top 5 this week"
      how="Five vendors with the most going on this week. Tap a name to learn more."
    >
      {picks.length ? (
        <ol className="ring-1 ring-border">
          {picks.map((pick, index) => (
            <VendorWeekItem key={pick.vendorSlug} pick={pick} index={index} />
          ))}
        </ol>
      ) : (
        <p className="text-base text-muted-foreground">
          We do not have vendor days for this week yet.
        </p>
      )}
    </HomePanel>
  );
}
