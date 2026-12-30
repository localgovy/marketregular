import { notFound } from "next/navigation";
import { AdminForm, AdminSubmit } from "@/components/admin/admin-form";
import { ConfirmDelete } from "@/components/admin/confirm-delete";
import { ListingAudiencePanel } from "@/components/listing-audience-panel";
import { MarketForm } from "@/components/admin/market-form";
import { RosterLinkForm, UnlinkVendorForm } from "@/components/admin/roster-link-form";
import { MaintenanceOverride } from "@/components/maintenance-opt-out-fields";
import { readOptOuts } from "@/lib/maintenance-sections";
import { MarketOwnerForm } from "@/components/admin/market-owner-form";
import { fetchAllRows, requireAdmin } from "@/lib/admin";
import { listingAudienceChannels, marketOpensDirections } from "@/lib/listing-audience";
import { loadListingAudience, loadProductSearchReport } from "@/lib/load-listing-audience";
import { ProductSearchPanel } from "@/components/product-search-panel";
import { openMarketApplyHref } from "@/lib/open-market-apply";
import { isSupabaseConfigured, WEEKDAYS } from "@/lib/constants";
import { formatSchedule, sortScheduleRows } from "@/lib/schedule";
import { readVendorPassword } from "@/lib/vendor-password";
import { deleteMarket, deleteMarketDateOverride, deleteSchedule, saveMarketDateOverride, saveSchedule } from "@/app/actions/admin";
import { Input } from "@/components/ui/input";
import type { Market, MarketSchedule, Vendor } from "@/types/database";

type RosterVendor = { name: string; maintenance_opt_outs: string[] | null };

type RosterRow = {
  vendor_id: string;
  stall: string | null;
  days: number[] | null;
  vendors: RosterVendor | RosterVendor[] | null;
};

function rosterVendor(row: RosterRow) {
  return Array.isArray(row.vendors) ? row.vendors[0] : row.vendors;
}

function rosterName(row: RosterRow) {
  return rosterVendor(row)?.name?.trim() || "Vendor";
}

function rosterKeepsMarkets(row: RosterRow) {
  return readOptOuts("vendor", rosterVendor(row)?.maintenance_opt_outs).includes("halls");
}

function rosterDays(days: number[] | null) {
  return (days ?? [])
    .map((day) => WEEKDAYS[day])
    .filter(Boolean)
    .join(", ");
}

export default async function EditMarketPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  if (!isSupabaseConfigured()) return null;
  const { id } = await params;
  const { supabase } = await requireAdmin();
  if (!supabase) return null;
  const { data: market } = await supabase.from("markets").select("*").eq("id", id).maybeSingle();
  if (!market) notFound();
  const [schedulesRes, closuresRes, rosterRes, vendors, owner, secret, audience, search, applyHref] = await Promise.all([
    supabase.from("market_schedules").select("*").eq("market_id", id),
    supabase.from("market_date_overrides").select("on_date, closed, opens_at, closes_at, note").eq("market_id", id).order("on_date"),
    supabase
      .from("market_vendors")
      .select("vendor_id, stall, days, vendors(name, maintenance_opt_outs)")
      .eq("market_id", id),
    fetchAllRows<Pick<Vendor, "id" | "name" | "maintenance_opt_outs">>((from, to) =>
      supabase.from("vendors").select("id, name, maintenance_opt_outs").order("name").range(from, to),
    ),
    market.claimed_by
      ? supabase.auth.admin.getUserById(market.claimed_by)
      : Promise.resolve({ data: { user: null } }),
    market.claimed_by
      ? supabase
          .from("vendor_sign_in_secrets")
          .select("ciphertext, chosen")
          .eq("user_id", market.claimed_by)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    loadListingAudience("market", id, "admin"),
    loadProductSearchReport("market", id, "admin"),
    openMarketApplyHref(id),
  ]);
  const schedules = (schedulesRes.data ?? []) as MarketSchedule[];
  const openDays = [
    ...new Set(
      schedules
        .map((row) => Number(row.weekday))
        .filter((day) => Number.isInteger(day) && day >= 0 && day <= 6),
    ),
  ].sort((a, b) => a - b);
  const ownerEmail = owner.data?.user?.email ?? null;
  const marketOptOuts = readOptOuts("market", market.maintenance_opt_outs);
  const hoursLeftAlone = marketOptOuts.includes("hours");
  const stallsLeftAlone = marketOptOuts.includes("roster");
  const passwordLine =
    secret.error
      ? null
      : secret.data && typeof secret.data.ciphertext === "string"
        ? readVendorPassword(secret.data.ciphertext, secret.data.chosen === true)
        : null;

  async function remove() {
    "use server";
    return deleteMarket(id);
  }

  return (
    <div className="grid gap-10">
      <ListingAudiencePanel
        report={audience}
        voice="this"
        name={market.name}
        published={market.status === "published"}
        channels={listingAudienceChannels({
          phone: market.phone,
          email: market.email,
          website: market.website,
          instagram: market.instagram,
          directions: marketOpensDirections({
            address: market.address,
            lat: market.lat,
            lng: market.lng,
          }),
          apply: applyHref != null,
        })}
      />
      <ProductSearchPanel
        report={search}
        kind="market"
        voice="this"
        name={market.name}
        published={market.status === "published"}
      />
      <MarketForm market={market as Market} />
      <section>
        <h2>Owner</h2>
        <p className="mt-2 mb-4 text-sm text-muted-foreground">
          They sign in at /market with this account. The market has no account yet, or this one already runs it.
        </p>
        <MarketOwnerForm marketId={id} ownerEmail={ownerEmail} />
        {secret.error ? (
          <p className="mt-3 text-sm text-destructive">Could not open that password.</p>
        ) : passwordLine ? (
          <p className="mt-3 text-sm">
            <span className="text-muted-foreground">{passwordLine.label}. </span>
            <span className="font-medium">{passwordLine.value}</span>
          </p>
        ) : null}
      </section>
      <section>
        <h2>Hours</h2>
        {hoursLeftAlone ? (
          <p className="mt-2 text-base text-muted-foreground">Hours stay with this market.</p>
        ) : null}
        {schedulesRes.error ? (
          <p className="mt-3 text-base text-muted-foreground">Could not load hours.</p>
        ) : null}
        <ul className="mt-3 divide-y divide-border">
          {sortScheduleRows(schedules).map((row) => {
              const formatted = formatSchedule(row);
              return (
                <li key={row.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 py-2 text-sm">
                  <div>
                    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3">
                      <span>{formatted.day}</span>
                      <span className="type-nums whitespace-nowrap">{formatted.hours}</span>
                    </div>
                    {formatted.detail ? <p className="text-sm text-muted-foreground">{formatted.detail}</p> : null}
                  </div>
                  <AdminForm action={deleteSchedule} className="flex flex-wrap items-center gap-3">
                    <input type="hidden" name="schedule_id" value={row.id} />
                    <input type="hidden" name="market_id" value={id} />
                    <MaintenanceOverride show={hoursLeftAlone} />
                    <AdminSubmit variant="ghost" size="sm" pendingLabel="Removing…">
                      Remove
                    </AdminSubmit>
                  </AdminForm>
                </li>
              );
            })}
        </ul>
        <AdminForm action={saveSchedule} resetOnSuccess className="mt-4 grid gap-2 sm:grid-cols-5">
          <input type="hidden" name="market_id" value={id} />
          <select name="weekday" aria-label="Weekday" className="h-8 rounded-lg border border-input px-2 text-sm">
            {WEEKDAYS.map((d, i) => (
              <option key={d} value={i}>
                {d}
              </option>
            ))}
          </select>
          <Input name="opens_at" type="time" required aria-label="Opens" />
          <Input name="closes_at" type="time" required aria-label="Closes" />
          <Input name="season_start" placeholder="MM-DD" aria-label="Season start" />
          <Input name="season_end" placeholder="MM-DD" aria-label="Season end" />
          <MaintenanceOverride show={hoursLeftAlone} className="sm:col-span-5" />
          <AdminSubmit className="sm:col-span-5 w-fit" pendingLabel="Saving…">
            Add hours
          </AdminSubmit>
        </AdminForm>
      </section>
      <section>
        <h2>Special dates</h2>
        <p className="mt-2 text-sm text-muted-foreground">A closed date is not offered for pickup. Special hours replace that day&apos;s weekly hours.</p>
        {(closuresRes.data ?? []).length ? (
          <ul className="mt-3 divide-y divide-border">
            {(closuresRes.data ?? []).map((row) => (
              <li key={String(row.on_date)} className="flex items-center justify-between gap-3 py-2 text-sm">
                <span>
                  <span className="type-nums">{String(row.on_date)}</span>
                  {row.closed ? " · Closed" : ` · ${String(row.opens_at).slice(0, 5)} to ${String(row.closes_at).slice(0, 5)}`}
                  {row.note ? ` · ${row.note}` : ""}
                </span>
                <AdminForm action={deleteMarketDateOverride}>
                  <input type="hidden" name="market_id" value={id} />
                  <input type="hidden" name="on_date" value={String(row.on_date)} />
                  <AdminSubmit pendingLabel="Removing…">Remove</AdminSubmit>
                </AdminForm>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-3 text-sm text-muted-foreground">No special dates.</p>
        )}
        <AdminForm action={saveMarketDateOverride} resetOnSuccess className="mt-4 grid gap-2 sm:grid-cols-3">
          <input type="hidden" name="market_id" value={id} />
          <Input name="on_date" type="date" required aria-label="Date" />
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="closed" value="1" />
            Closed
          </label>
          <Input name="opens_at" type="time" aria-label="Opens" />
          <Input name="closes_at" type="time" aria-label="Closes" />
          <Input name="note" placeholder="Note" aria-label="Note" />
          <AdminSubmit className="w-fit" pendingLabel="Saving…">Save date</AdminSubmit>
        </AdminForm>
      </section>
      <section>
        <h2>Vendors</h2>
        {stallsLeftAlone ? (
          <p className="mt-2 text-base text-muted-foreground">Vendors stay with this market.</p>
        ) : null}
        {rosterRes.error ? (
          <p className="mt-3 text-base text-muted-foreground">Could not load vendors.</p>
        ) : ((rosterRes.data ?? []) as RosterRow[]).length ? (
          <ul className="mt-3 divide-y divide-border">
            {((rosterRes.data ?? []) as RosterRow[])
              .slice()
              .sort((a, b) => rosterName(a).localeCompare(rosterName(b)))
              .map((row) => (
                <li key={row.vendor_id} className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 py-2 text-sm">
                  <div>
                    <p>{rosterName(row)}</p>
                    <p className="text-sm text-muted-foreground">
                      {[row.stall?.trim() || null, rosterDays(row.days) || "No days"].filter(Boolean).join(" · ")}
                    </p>
                  </div>
                  <UnlinkVendorForm
                    marketId={id}
                    vendorId={row.vendor_id}
                    showOverride={stallsLeftAlone || rosterKeepsMarkets(row)}
                  />
                </li>
              ))}
          </ul>
        ) : (
          <p className="mt-3 text-base text-muted-foreground">No vendors linked yet.</p>
        )}
        {schedulesRes.error ? (
          <p className="mt-4 text-sm text-muted-foreground">Could not load hours.</p>
        ) : (
          <RosterLinkForm
            marketId={id}
            marketManual={stallsLeftAlone}
            openDays={openDays}
            hours={schedules.map((row) => ({
              weekday: Number(row.weekday),
              opens_at: row.opens_at,
              closes_at: row.closes_at,
              season_start: row.season_start,
              season_end: row.season_end,
              notes: row.notes,
            }))}
            vendors={vendors.map((vendor) => ({
              id: vendor.id,
              name: vendor.name,
              keepsMarkets: readOptOuts("vendor", vendor.maintenance_opt_outs).includes("halls"),
            }))}
          />
        )}
      </section>
      <ConfirmDelete action={remove} label="Delete market" confirm="Delete this market? This cannot be undone." />
    </div>
  );
}
