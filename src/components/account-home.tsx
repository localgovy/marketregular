import Link from "next/link";
import { AccountCensus } from "@/components/account-census";
import { AccountHandleForm } from "@/components/account-handle-form";
import { AccountNameForm } from "@/components/account-name-form";
import { DeleteOwnPostForm } from "@/components/delete-own-post-form";
import { SignOutForm } from "@/components/sign-out-form";
import { AccountSavedLists } from "@/components/account-saved";
import type { SavedNote } from "@/components/saved-notes";
import { DeleteAccountForm } from "@/components/delete-account-form";
import { EmailVisitButton } from "@/components/email-visit-button";
import { HomePanel } from "@/components/home-panel";
import { VendorTodayItem, VendorWeekItem } from "@/components/home-vendors-item";
import { ListingComposer } from "@/components/listing-composer";
import { ReviewScore } from "@/components/listing-score";
import {
  AccountMark,
  BangMark,
  BookmarkMark,
  CrateMark,
  KeyMark,
  PencilMark,
  RosetteMark,
  StarMark,
} from "@/components/marks";
import { NowLabel } from "@/components/now-label";
import { TorontoWeek } from "@/components/toronto-week";
import { Button } from "@/components/ui/button";
import { copyText, siteCopy } from "@/content/site-copy";
import { currentSaveSlugs, type SaveAlias } from "@/lib/save-aliases";
import { externalHref } from "@/lib/format";
import { TimeAgo } from "@/components/time-ago";
import { decodeFloorBody } from "@/lib/floor-note";
import { tagLabel } from "@/lib/find-paths";
import type { GeoMarket } from "@/lib/geo";
import { slimUpcomingGroups, type UpcomingGroup } from "@/lib/upcoming";
import type { VendorTodayRow, VendorWeekPick } from "@/lib/vendor-week";
import type { Market, PortalApplication, Profile, StallRef, Vendor } from "@/types/database";
import type { AccountPost } from "@/lib/data/account";
import type { Saves } from "@/lib/saves";
import { formatTorontoStamp, fulfillmentLabel, orderStatusLabel } from "@/lib/selling";
import { formatPrice } from "@/lib/format";
import { portalApplicationNext } from "@/lib/portal-application";

function marketFromPost(markets: AccountPost["markets"]) {
  if (
    markets &&
    typeof markets === "object" &&
    "slug" in markets &&
    "name" in markets &&
    typeof markets.slug === "string" &&
    typeof markets.name === "string"
  ) {
    return markets;
  }
  return null;
}

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "R";
  if (parts.length === 1) return parts[0].slice(0, 1).toUpperCase();
  return `${parts[0].slice(0, 1)}${parts[parts.length - 1].slice(0, 1)}`.toUpperCase();
}

export function AccountHome({
  profile,
  email,
  hasPassword,
  recentSignIn,
  markets,
  vendors,
  nextHours,
  vendorWhen,
  week,
  sellingToday,
  stallWeek,
  geoMarkets,
  stalls,
  initialMarketId,
  posts,
  notes,
  applications,
  saves,
  aliases = [],
  reviewCount,
  visitPlanEmailedAt,
  orders,
  ownedStalls = [],
  ownedMarkets = [],
  portalUnavailable = null,
}: {
  profile: Profile;
  email: string | null;
  hasPassword: boolean;
  recentSignIn: boolean;
  markets: Market[];
  vendors: Vendor[];
  nextHours: Record<string, string>;
  vendorWhen: Record<string, string>;
  week: UpcomingGroup[];
  sellingToday: VendorTodayRow[];
  stallWeek: VendorWeekPick[];
  geoMarkets: GeoMarket[];
  stalls: Array<Pick<StallRef, "id" | "name" | "slug" | "market_id" | "stall">>;
  initialMarketId?: string;
  posts: AccountPost[];
  notes: SavedNote[];
  applications: PortalApplication[];
  saves: Saves;
  aliases?: readonly SaveAlias[];
  reviewCount: number;
  visitPlanEmailedAt?: string | null;
  orders: Array<{
    id: string;
    purchaseId?: string | null;
    itemName: string;
    quantity: number;
    chargeCents: number;
    serviceFeeCents: number;
    fulfillment: string;
    status: string;
    readyAt: string | null;
    confirmedAt: string | null;
    pickedUpAt: string | null;
    disputedAt: string | null;
    pickupStartsAt: string | null;
    vendorName: string;
    vendorSlug: string;
  }>;
  ownedStalls?: Array<{ id: string; name: string; slug: string }>;
  ownedMarkets?: Array<{ id: string; name: string }>;
  portalUnavailable?: string | null;
}) {
  const name = profile.display_name?.trim() || "Regular";
  const handle = profile.username ? `@${profile.username}` : null;
  const visitSource = saves.markets.length > 0 ? saves.markets : (profile.favorite_market_slugs ?? []);
  const visitSlugs = currentSaveSlugs(aliases, "market", visitSource).slice(0, 3);
  const vendorBySlug = new Map(vendors.map((vendor) => [vendor.slug, vendor]));
  const listingName = new Map<string, { name: string; href: string | null }>();
  for (const market of markets) {
    listingName.set(`market:${market.id}`, {
      name: market.name,
      href: `/markets/${market.slug}`,
    });
  }
  for (const vendor of vendors) {
    listingName.set(`vendor:${vendor.id}`, {
      name: vendor.name,
      href: `/vendors/${vendor.slug}`,
    });
  }
  for (const owned of ownedStalls) {
    const published = listingName.get(`vendor:${owned.id}`);
    listingName.set(`vendor:${owned.id}`, {
      name: owned.name,
      href: published?.href ?? null,
    });
  }
  const ownedIds = {
    vendor: new Set(ownedStalls.map(({ id }) => id)),
    market: new Set(ownedMarkets.map(({ id }) => id)),
  };

  return (
    <div>
      <AccountCensus initialSaves={saves} reviewCount={reviewCount} />

      <div className="mx-auto w-full max-w-6xl px-4 py-8 lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(16rem,20rem)] lg:items-start lg:gap-5 lg:px-6">
        <div className="grid min-w-0 gap-5">
          <header className="max-w-2xl">
            <p className="type-kicker text-muted-foreground">{siteCopy["/account"].profile}</p>
            <h1>{name}</h1>
            <p className="type-lede mt-2 text-muted-foreground">
              {copyText(siteCopy["/account"].lede)}
            </p>
            <nav aria-label="Account sections" className="mt-4 flex flex-wrap gap-2">
              <Link href="#saved" className="rounded-md border px-3 py-2 text-sm font-medium hover:bg-secondary">Saved items</Link>
              <Link href="#portals" className="rounded-md border px-3 py-2 text-sm font-medium hover:bg-secondary">Listings &amp; requests</Link>
              <Link href="#plate" className="rounded-md border px-3 py-2 text-sm font-medium hover:bg-secondary">Account settings</Link>
            </nav>
          </header>

          <section>
            <h2>{siteCopy["/account"].orders}</h2>
            {orders.length ? (
              <ul className="mt-3 divide-y divide-border">
                {orders.map((order) => {
                  const pickupStamp = order.pickupStartsAt ? formatTorontoStamp(order.pickupStartsAt) : null;
                  return (
                  <li key={order.id} className="grid gap-1 py-3">
                    <p className="text-base font-medium">
                      {order.vendorSlug ? (
                        <Link href={order.purchaseId ? `/orders/${order.purchaseId}` : `/vendors/${order.vendorSlug}/orders/${order.id}`} className="hover:underline">
                          {order.itemName}
                        </Link>
                      ) : (
                        order.itemName
                      )}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {order.vendorSlug ? (
                        <Link href={`/vendors/${order.vendorSlug}`} className="font-medium text-foreground hover:underline">
                          {order.vendorName}
                        </Link>
                      ) : (
                        order.vendorName
                      )}
                    </p>
                    <p className="type-nums text-sm text-muted-foreground">
                      {order.quantity} · {formatPrice(order.chargeCents)}
                      {order.serviceFeeCents > 0
                        ? ` plus ${formatPrice(order.serviceFeeCents)} service fee · ${formatPrice(order.chargeCents + order.serviceFeeCents)}`
                        : ""}{" "}
                      · {fulfillmentLabel(order.fulfillment)}
                      {pickupStamp ? ` · ${pickupStamp}` : ""} · {orderStatusLabel(order.status, order.readyAt, { confirmedAt: order.confirmedAt, pickedUpAt: order.pickedUpAt, disputedAt: order.disputedAt })}
                    </p>
                  </li>
                  );
                })}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-muted-foreground">No orders yet.</p>
            )}
          </section>

          <TorontoWeek
            id="week"
            groups={slimUpcomingGroups(week)}
            kicker="From your saved list"
            title="This week"
            how="Your saved markets' schedules throughout the week, click on a name for more info."
            empty="Save a market or a vendor and this week's hours show up here."
            action={
              <Link href="/markets" className="hover:underline">
                Full Markets List
              </Link>
            }
          />

          {sellingToday.length ? (
            <HomePanel
              id="stalls-today"
              tone="vendors"
              icon={CrateMark}
              kicker="From your vendors"
              title="Selling today"
              how={
                <>
                  Saved vendors still selling today, or opening later today.
                  <span className="mt-2 flex flex-wrap items-center gap-2">
                    <NowLabel>{siteCopy["every page"].status.sellingNow}</NowLabel>
                    <span>Selling this minute.</span>
                  </span>
                </>
              }
            >
              <ul className="ring-1 ring-border">
                {sellingToday.map((row) => (
                  <VendorTodayItem key={`${row.vendorSlug}-${row.marketSlug}`} row={row} />
                ))}
              </ul>
            </HomePanel>
          ) : null}

          <HomePanel
            id="saved"
            tone="here"
            icon={BookmarkMark}
            kicker="On this account"
            title="Saved"
            how="Your saves. Find your favourites."
            action={
              <Link href="/saved" className="hover:underline">
                Full Saved List
              </Link>
            }
          >
            <AccountSavedLists
              markets={markets}
              vendors={vendors}
              notes={notes}
              nextHours={nextHours}
              vendorWhen={vendorWhen}
              initialSaves={saves}
              aliases={aliases}
            />
            {visitSlugs.length ? (
              <EmailVisitButton
                className="mt-4"
                slugs={visitSlugs}
                lastSentAt={visitPlanEmailedAt}
              />
            ) : null}
          </HomePanel>

          <HomePanel
            id="note"
            tone="vendors"
            icon={PencilMark}
            kicker="On the live list"
            title="Leave a review"
            how="Give others a taste of what you experienced at a market or vendor. Rate out of 5 and tag the market or vendor. Tell us how it really was."
          >
            <ListingComposer
              signedIn
              markets={geoMarkets}
              stalls={stalls}
              initialMarketId={initialMarketId}
              className="rounded-md ring-1 ring-border"
            />
          </HomePanel>

          <HomePanel
            id="reviews"
            tone="menus"
            icon={StarMark}
            kicker="Under your name"
            title="Your reviews"
            how="These show on the market or vendor. Delete one if you change your mind."
            action={
              <Link href="#note" className="hover:underline">
                Write one
              </Link>
            }
          >
            {posts.length ? (
              <ul className="ring-1 ring-border">
                {posts.map((post) => {
                  const decoded = decodeFloorBody(post.body);
                  const market = marketFromPost(post.markets);
                  const vendor = decoded.vendorSlug
                    ? vendorBySlug.get(decoded.vendorSlug)
                    : undefined;
                  return (
                    <li
                      key={post.id}
                      className="grid gap-2 border-b border-border px-3 py-3 last:border-b-0"
                    >
                      <p className="flex flex-wrap items-baseline gap-x-1 text-sm leading-snug text-muted-foreground">
                        {vendor ? (
                          <Link
                            href={`/vendors/${vendor.slug}`}
                            className="font-medium text-foreground hover:underline"
                          >
                            {vendor.name}
                          </Link>
                        ) : null}
                        {vendor && market ? <span aria-hidden>·</span> : null}
                        {market ? (
                          <Link href={`/markets/${market.slug}`} className="hover:underline">
                            {market.name}
                          </Link>
                        ) : null}
                        {decoded.rating ? (
                          <>
                            <span aria-hidden>·</span>
                            <ReviewScore value={decoded.rating} />
                          </>
                        ) : null}
                        <span aria-hidden>·</span>
                        <TimeAgo className="type-nums" iso={post.created_at} />
                      </p>
                      <p className="text-base leading-snug">{decoded.body}</p>
                      {decoded.tags.length ? (
                        <p className="text-sm">
                          {decoded.tags.map((tag, index) => (
                            <span key={tag}>
                              {index > 0 ? " " : null}
                              <Link
                                href={`/feed?tag=${encodeURIComponent(tag)}`}
                                className="text-primary hover:underline"
                              >
                                {tagLabel(tag)}
                              </Link>
                            </span>
                          ))}
                        </p>
                      ) : null}
                      <DeleteOwnPostForm id={post.id} />
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="text-base text-muted-foreground">
                Nothing written yet.{" "}
                <Link href="#note" className="font-medium text-primary hover:underline">
                  Tell the next shopper
                </Link>{" "}
                what was fresh at the vendors.
              </p>
            )}
          </HomePanel>
        </div>

        <aside className="mt-8 grid gap-5 lg:mt-0">
          <HomePanel
            id="plate"
            tone="find"
            icon={AccountMark}
            kicker="On posts"
            title="Name and sign-in"
            how="Your handle is your unique name, but your 'Name on posts' is what people actually see."
          >
            <div className="flex items-center gap-3 pb-4">
              {externalHref(profile.avatar_url) &&
              !/\.svg([?#]|$)/i.test(profile.avatar_url ?? "") ? (
                // Google (and similar) profile photos are off our image host list.
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={externalHref(profile.avatar_url) ?? undefined}
                  alt=""
                  width={40}
                  height={40}
                  className="stall-chip-sm size-10 object-cover"
                />
              ) : (
                <span className="stall-chip-sm flex size-10 shrink-0 items-center justify-center bg-primary-foreground/15 font-medium text-primary-foreground">
                  {initials(name)}
                </span>
              )}
              <div className="min-w-0">
                <p className="text-base font-medium text-primary-foreground">{name}</p>
                {handle ? (
                  <p className="text-sm text-chalk">{handle}</p>
                ) : null}
                {email ? (
                  <p className="break-all text-sm text-chalk">{email}</p>
                ) : null}
              </div>
            </div>
            <AccountNameForm displayName={profile.display_name ?? ""} />
            <div className="mt-4">
              <AccountHandleForm username={profile.username} />
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              <Link
                href="/account/password"
                className="text-sm font-medium text-primary-foreground underline underline-offset-4"
              >
                {hasPassword ? "Change password" : "Set a password"}
              </Link>
              {profile.role === "admin" ? (
                <Link
                  href="/admin"
                  className="text-sm font-medium text-primary-foreground underline underline-offset-4"
                >
                  Admin
                </Link>
              ) : null}
              <Link href="#delete" className="text-sm font-medium text-primary-foreground underline underline-offset-4">
                Delete account
              </Link>
            </div>
            <SignOutForm className="mt-4">
              <Button
                type="submit"
                variant="outline"
                className="border-primary-foreground/30 bg-transparent text-primary-foreground hover:bg-primary-foreground/10 hover:text-primary-foreground"
              >
                Sign out
              </Button>
            </SignOutForm>
          </HomePanel>

          {stallWeek.length ? (
            <HomePanel
              id="stalls-week"
              place="rail"
              tone="menus"
              icon={RosetteMark}
              kicker="This week's vendors"
              title="Your vendors this week"
              how="Where the vendors you saved are on the calendar."
            >
              <ul className="ring-1 ring-border">
                {stallWeek.map((pick) => (
                  <VendorWeekItem key={pick.vendorSlug} pick={pick} />
                ))}
              </ul>
            </HomePanel>
          ) : null}

          <HomePanel
              id="portals"
              tone="back"
              icon={KeyMark}
              kicker="Listings"
              title="Listings & requests"
              how="Manage your listings or check a request using this account."
            >
              {portalUnavailable ? <p className="mb-3 text-base text-muted-foreground">{portalUnavailable}</p> : null}
              {ownedMarkets.length || ownedStalls.length ? (
                <ul className="mb-3 ring-1 ring-border">
                  {ownedMarkets.map((market) => (
                    <li
                      key={market.id}
                      className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3 border-b border-border px-3 py-2.5 last:border-b-0"
                    >
                      <span className="min-w-0 font-medium">{market.name}</span>
                      <Link href={`/market/${market.id}`} className="shrink-0 text-sm font-medium hover:underline">
                        Edit market
                      </Link>
                    </li>
                  ))}
                  {ownedStalls.map((stall) => (
                    <li
                      key={stall.id}
                      className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3 border-b border-border px-3 py-2.5 last:border-b-0"
                    >
                      <span className="min-w-0 font-medium">{stall.name}</span>
                      <Link href={`/vendor/${stall.id}`} prefetch={false} className="shrink-0 text-sm font-medium hover:underline">
                        Edit vendor
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : null}
              {applications.length ? (
              <ul className="ring-1 ring-border">
                {applications.map((application) => {
                  const targetId = application.assigned_target_id || application.requested_target_id;
                  const listing = targetId ? listingName.get(`${application.kind}:${targetId}`) : null;
                  const name =
                    listing?.name ||
                    application.organization_name ||
                    (application.kind === "market" ? "Market account" : "Vendor account");
                  const next = portalApplicationNext(application, ownedIds[application.kind]);
                  return (
                    <li
                      key={application.id}
                      className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3 border-b border-border px-3 py-2.5 last:border-b-0"
                    >
                      {listing?.href ? (
                        <Link href={listing.href} className="min-w-0 font-medium hover:underline">
                          {name}
                        </Link>
                      ) : (
                        <span className="min-w-0 font-medium">{name}</span>
                      )}
                      <span className="flex shrink-0 flex-col items-end gap-1 text-sm text-muted-foreground">
                        <span>{application.kind === "market" ? "Market" : "Vendor"} · {next.status}</span>
                        <Link href={next.href} className="font-medium text-foreground hover:underline">
                          {next.label}
                        </Link>
                      </span>
                    </li>
                  );
                })}
              </ul>
              ) : null}
              <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-sm font-medium">
                <Link href="/vendor" className="underline underline-offset-4">Vendor portal</Link>
                <Link href="/market" className="underline underline-offset-4">Market portal</Link>
              </div>
          </HomePanel>

          <HomePanel
            id="delete"
            tone="back"
            icon={BangMark}
            kicker="Leave"
            title="Delete account"
            how="Removes your sign-in, saved list, reviews, and portal requests. It cannot be undone."
          >
            <DeleteAccountForm hasPassword={hasPassword} recentSignIn={recentSignIn} />
          </HomePanel>
        </aside>
      </div>
    </div>
  );
}
