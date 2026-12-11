"use client";

import Link from "next/link";
import { useActionState, useEffect, useRef, useState } from "react";
import {
  loadMarketInviteDesk,
  saveMarketInvitePrefs,
  searchVendorsForMarket,
  sendMarketVendorInvite,
  withdrawMarketVendorInvite,
} from "@/app/actions/vendor-invites";
import { SearchMark } from "@/components/marks";
import { StallEmblem } from "@/components/stall-emblem";
import { SearchField } from "@/components/search-field";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { WEEKDAYS } from "@/lib/constants";
import { formatPrice } from "@/lib/format";
import { formatAudienceCount } from "@/lib/listing-audience";
import { daysLabel } from "@/lib/market-desk";
import {
  productSearchDraftCopy,
  productSearchEmptyCopy,
  productSearchUnavailableCopy,
  UNMET_DEMAND_MATCHES,
  UNMET_DEMAND_TITLE,
  unmetDemandLede,
  unmetDemandLabel,
  unmetDemandNoMatchCopy,
  unmetDemandNoneCopy,
  unmetDemandPhrases,
  type ProductSearchReport,
} from "@/lib/product-search-analytics";
import { cn } from "@/lib/utils";
import {
  inviteSearchWords,
  type MarketInvitePending,
  type MarketInviteReply,
  type VendorSearchCard,
} from "@/lib/vendor-invite";
import { type PortalResult } from "@/lib/vendor-portal";
import { PRODUCT_CATEGORIES, PRODUCT_CATEGORY_LABELS, type ProductCategory } from "@/types/database";

const actionButton = "h-11 px-4";

function Chip({
  pressed,
  children,
  onClick,
}: {
  pressed: boolean;
  children: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={cn(
        "stall-chip-sm inline-flex min-h-11 cursor-pointer items-center px-3 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
        pressed ? "bg-primary text-primary-foreground" : "bg-card text-primary ring-1 ring-border hover:bg-secondary",
      )}
    >
      {children}
    </button>
  );
}

function reachCopy(card: VendorSearchCard) {
  if (card.onRoster) return "Already at this market.";
  if (!card.invitesOpen) return "Not taking invitations.";
  if (card.reachable === "none") return "No way to reach them.";
  if (card.inviteStatus === "pending") return "Invitation sent.";
  if (card.inviteStatus === "declined") return "They declined.";
  if (card.reachable === "inbox") return "They have a vendor account.";
  return "They have a contact email.";
}

function canInvite(card: VendorSearchCard, openDays: number[]) {
  return (
    openDays.length > 0
    && !card.onRoster
    && card.invitesOpen
    && card.reachable !== "none"
    && card.inviteStatus !== "pending"
  );
}

function linesForPhrase(card: VendorSearchCard, phrase: string) {
  const words = inviteSearchWords(phrase);
  if (!words.length) return [];
  return card.products.filter((product) =>
    words.some((word) => product.name.toLowerCase().includes(word)),
  );
}

function markInvited(cards: VendorSearchCard[], vendorId: string, inviteId: string) {
  return cards.map((card) => (
    card.id === vendorId ? { ...card, inviteStatus: "pending" as const, inviteId } : card
  ));
}

function InvitationForm({
  marketId,
  vendorId,
  openDays,
  message,
  days,
  pending,
  action,
  onMessage,
  onDays,
  onCancel,
  idPrefix,
}: {
  marketId: string;
  vendorId: string;
  openDays: number[];
  message: string;
  days: number[];
  pending: boolean;
  action: (payload: FormData) => void;
  onMessage: (message: string) => void;
  onDays: (days: number[]) => void;
  onCancel: () => void;
  idPrefix?: string;
}) {
  const fieldId = `${idPrefix ?? "invite"}-${vendorId}`;
  return (
    <form action={action} className="grid gap-3 border border-border p-3">
      <input type="hidden" name="market_id" value={marketId} />
      <input type="hidden" name="vendor_id" value={vendorId} />
      <input type="hidden" name="open_days" value={openDays.join(",")} />
      {days.map((day) => <input key={day} type="hidden" name="days" value={day} />)}
      <div className="grid gap-2">
        <Label htmlFor={fieldId}>Message</Label>
        <Textarea
          id={fieldId}
          name="message"
          value={message}
          onChange={(event) => onMessage(event.target.value)}
          maxLength={2000}
          rows={4}
          required
        />
      </div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Days">
        {openDays.map((day) => (
          <Chip
            key={day}
            pressed={days.includes(day)}
            onClick={() => {
              const next = days.includes(day)
                ? days.filter((item) => item !== day)
                : [...days, day].sort((left, right) => left - right);
              onDays(next);
            }}
          >
            {WEEKDAYS[day] ?? ""}
          </Chip>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" className={actionButton} disabled={pending || days.length === 0}>
          {pending ? "Sending…" : "Send invitation"}
        </Button>
        <button type="button" className="text-base font-medium text-primary underline underline-offset-4" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

export function MarketVendorSearch({
  marketId,
  marketName,
  openDays,
  preview = false,
  search,
  published = true,
}: {
  marketId: string;
  marketName: string;
  openDays: number[];
  preview?: boolean;
  /** Omitted when this desk did not load search totals. Null means they could not be loaded. */
  search?: ProductSearchReport | null;
  published?: boolean;
}) {
  const [lookingFor, setLookingFor] = useState<string[]>([]);
  const [template, setTemplate] = useState("");
  const [pendingInvites, setPendingInvites] = useState<MarketInvitePending[]>([]);
  const [replies, setReplies] = useState<MarketInviteReply[]>([]);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [hideRoster, setHideRoster] = useState(true);
  const [hidePending, setHidePending] = useState(true);
  const [near, setNear] = useState(false);
  const [weekday, setWeekday] = useState(false);
  const [reachableOnly, setReachableOnly] = useState(false);
  const [sort, setSort] = useState<"fit" | "name" | "nearest">("fit");
  const [vendors, setVendors] = useState<VendorSearchCard[]>([]);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [deskError, setDeskError] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [searching, setSearching] = useState(true);
  const [prefsReady, setPrefsReady] = useState(preview);
  const [composer, setComposer] = useState<{ vendorId: string; message: string; days: number[] } | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [activePhrase, setActivePhrase] = useState<string | null>(null);
  const [matches, setMatches] = useState<VendorSearchCard[]>([]);
  const [matching, setMatching] = useState(false);
  const [matchError, setMatchError] = useState<string | null>(null);
  const [matchNotice, setMatchNotice] = useState<string | null>(null);
  const request = useRef(0);
  const demandRequest = useRef(0);
  const hydrated = useRef(false);
  const [prefsState, savePrefs, prefsPending] = useActionState(
    async (_prev: PortalResult | undefined, formData: FormData) => {
      const result = await saveMarketInvitePrefs(formData);
      if (result.message) setRefresh((value) => value + 1);
      return result;
    },
    undefined,
  );
  const [, invite, invitePending] = useActionState(
    async (_prev: PortalResult | undefined, formData: FormData) => {
      const result = await sendMarketVendorInvite(formData);
      const vendorId = String(formData.get("vendor_id") ?? "");
      if (result.error) {
        setBanner({ tone: "bad", text: result.error });
        return result;
      }
      if (result.message) {
        setBanner({ tone: "ok", text: result.message });
        if (result.inviteId && vendorId) {
          setVendors((current) => markInvited(current, vendorId, result.inviteId ?? ""));
          setMatches((current) => markInvited(current, vendorId, result.inviteId ?? ""));
        }
        setComposer(null);
        setRefresh((value) => value + 1);
      }
      return result;
    },
    undefined,
  );
  const [, withdraw, withdrawPending] = useActionState(
    async (_prev: PortalResult | undefined, formData: FormData) => {
      const result = await withdrawMarketVendorInvite(formData);
      if (result.error) setBanner({ tone: "bad", text: result.error });
      if (result.message) {
        setBanner({ tone: "ok", text: result.message });
        setRefresh((value) => value + 1);
      }
      return result;
    },
    undefined,
  );

  useEffect(() => {
    if (preview) return;
    let cancel = false;
    void loadMarketInviteDesk(marketId).then((desk) => {
      if (cancel) return;
      if (desk.error) {
        setDeskError(desk.error);
      } else {
        setDeskError(null);
        if (!hydrated.current) {
          setLookingFor(desk.categories);
          setTemplate(desk.messageTemplate);
          hydrated.current = true;
        }
        setPendingInvites(desk.pending);
        setReplies(desk.replies);
      }
      setPrefsReady(true);
    });
    return () => {
      cancel = true;
    };
  }, [marketId, preview, refresh]);

  useEffect(() => {
    if (preview || !prefsReady) return;
    let cancel = false;
    const ticket = ++request.current;
    const handle = setTimeout(() => {
      setSearching(true);
      void searchVendorsForMarket({
        marketId,
        query,
        category,
        hideRoster,
        hidePending,
        near,
        weekday,
        reachableOnly,
        lookingFor,
        sort,
      }).then((result) => {
        if (cancel || ticket !== request.current) return;
        setSearching(false);
        setSearchError(result.error);
        setNotice(result.notice);
        setVendors(result.vendors);
      });
    }, 250);
    return () => {
      cancel = true;
      clearTimeout(handle);
    };
  }, [
    marketId,
    query,
    category,
    hideRoster,
    hidePending,
    near,
    weekday,
    reachableOnly,
    lookingFor,
    sort,
    preview,
    refresh,
    prefsReady,
  ]);

  function toggleLooking(slug: string) {
    setLookingFor((current) => (
      current.includes(slug) ? current.filter((item) => item !== slug) : [...current, slug]
    ));
  }

  function openComposer(card: VendorSearchCard) {
    setComposer({
      vendorId: card.id,
      message: template.trim() || `We would like you at ${marketName}.`,
      days: openDays.slice(),
    });
  }

  function toggleDemand(phrase: string) {
    const next = activePhrase === phrase ? null : phrase;
    setActivePhrase(next);
    setMatches([]);
    setMatchError(null);
    setMatching(Boolean(next) && !preview);
    setMatchNotice(next && preview ? "This preview does not search." : null);
  }

  useEffect(() => {
    if (preview || search === undefined || !activePhrase) return;
    let cancel = false;
    const ticket = ++demandRequest.current;
    const phrase = activePhrase;
    const handle = setTimeout(() => {
      setMatching(true);
      void searchVendorsForMarket({
        marketId,
        query: phrase,
        category: "",
        hideRoster: true,
        hidePending: false,
        near: true,
        weekday: false,
        reachableOnly: false,
        lookingFor: [],
        sort: "nearest",
      }).then((result) => {
        if (cancel || ticket !== demandRequest.current) return;
        setMatching(false);
        setMatchError(result.error);
        setMatchNotice(result.notice);
        setMatches(result.vendors.slice(0, UNMET_DEMAND_MATCHES));
      });
    }, 250);
    return () => {
      cancel = true;
      clearTimeout(handle);
    };
  }, [activePhrase, marketId, preview, refresh, search]);

  return (
    <>
      <header className="mb-6 border-b border-border pb-4">
        <h1 id="market-portal-heading" tabIndex={-1} className="outline-none">Find vendors</h1>
        <p className="type-lede mt-2 text-muted-foreground">
          Search the directory and invite someone to sell here. They join the roster when they accept.
        </p>
      </header>
      {banner ? (
        <p role="status" className={banner.tone === "bad" ? "mb-4 text-base text-destructive" : "mb-4 text-base text-primary"}>
          {banner.text}
        </p>
      ) : null}
      {search !== undefined ? (
        <UnmetDemand
          report={search}
          published={published}
          activePhrase={activePhrase}
          matches={matches}
          matching={matching}
          matchError={matchError}
          matchNotice={matchNotice}
          openDays={openDays}
          marketId={marketId}
          composer={composer}
          invitePending={invitePending}
          withdrawPending={withdrawPending}
          invite={invite}
          withdraw={withdraw}
          onToggle={toggleDemand}
          onOpen={openComposer}
          onMessage={(message) => setComposer((current) => current ? { ...current, message } : current)}
          onDays={(days) => setComposer((current) => current ? { ...current, days } : current)}
          onCancel={() => setComposer(null)}
        />
      ) : null}
      {preview ? <p className="text-base text-muted-foreground">This preview does not search.</p> : (
        <div className="grid gap-4">
          <section className="min-w-0 border border-border bg-card">
            <div className="border-b border-border px-4 py-3">
              <h2>Looking for</h2>
              <p className="mt-2 text-base text-muted-foreground">Best fit puts these categories first. Save the message you want to start from.</p>
            </div>
            <form action={savePrefs} className="grid gap-4 px-4 py-4">
              <input type="hidden" name="market_id" value={marketId} />
              {lookingFor.map((slug) => <input key={slug} type="hidden" name="categories" value={slug} />)}
              <div className="flex flex-wrap gap-2" role="group" aria-label="Categories you want">
                {PRODUCT_CATEGORIES.map((slug) => (
                  <Chip key={slug} pressed={lookingFor.includes(slug)} onClick={() => toggleLooking(slug)}>
                    {PRODUCT_CATEGORY_LABELS[slug]}
                  </Chip>
                ))}
              </div>
              <div className="grid gap-2">
                <Label htmlFor="invite-template">Invitation</Label>
                <Textarea
                  id="invite-template"
                  name="message"
                  value={template}
                  onChange={(event) => setTemplate(event.target.value)}
                  maxLength={2000}
                  rows={4}
                  placeholder={`We would like you at ${marketName}.`}
                />
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <Button type="submit" className={actionButton} disabled={prefsPending}>
                  {prefsPending ? "Saving…" : "Save"}
                </Button>
                {prefsState?.error ? <p className="text-sm text-destructive">{prefsState.error}</p> : null}
                {prefsState?.message ? <p role="status" className="text-base text-primary">{prefsState.message}</p> : null}
              </div>
            </form>
          </section>

          {pendingInvites.length ? (
            <section className="min-w-0 border border-border bg-card">
              <div className="border-b border-border px-4 py-3">
                <h2>Waiting on a reply</h2>
              </div>
              <ul className="divide-y divide-border">
                {pendingInvites.map((inviteRow) => (
                  <li key={inviteRow.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                    <div className="min-w-0">
                      <p className="text-base font-medium">{inviteRow.vendorName}</p>
                      <p className="text-sm text-muted-foreground">{daysLabel(inviteRow.days)}</p>
                    </div>
                    <form action={withdraw}>
                      <input type="hidden" name="market_id" value={marketId} />
                      <input type="hidden" name="invite_id" value={inviteRow.id} />
                      <Button type="submit" variant="outline" className={actionButton} disabled={withdrawPending}>
                        Withdraw invitation
                      </Button>
                    </form>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {replies.length ? (
            <section className="min-w-0 border border-border bg-card">
              <div className="border-b border-border px-4 py-3">
                <h2>Replies</h2>
              </div>
              <ul className="divide-y divide-border">
                {replies.map((reply) => (
                  <li key={reply.id} className="px-4 py-3">
                    <p className="text-base font-medium">{reply.vendorName}</p>
                    <p className="text-base text-muted-foreground">
                      {reply.status === "accepted" ? "Accepted." : "Declined."}
                      {reply.note ? ` ${reply.note}` : ""}
                    </p>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <div className="grid gap-3">
            <SearchField size="panel" value={query} onChange={setQuery} aria-label="Search vendors" placeholder="Search vendors" />
            <div className="flex flex-wrap items-center gap-2">
              <label className="text-base font-medium" htmlFor="vendor-search-category">Category</label>
              <select
                id="vendor-search-category"
                value={category}
                onChange={(event) => setCategory(event.target.value)}
                className="h-11 border border-border bg-card px-3 text-base"
              >
                <option value="">Any category</option>
                {PRODUCT_CATEGORIES.map((slug) => (
                  <option key={slug} value={slug}>{PRODUCT_CATEGORY_LABELS[slug as ProductCategory]}</option>
                ))}
              </select>
            </div>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Filters">
              <Chip pressed={near} onClick={() => setNear((value) => !value)}>Near this market</Chip>
              <Chip pressed={weekday} onClick={() => setWeekday((value) => !value)}>Sells on your days</Chip>
              <Chip pressed={reachableOnly} onClick={() => setReachableOnly((value) => !value)}>Can be reached</Chip>
              <Chip pressed={hideRoster} onClick={() => setHideRoster((value) => !value)}>Hide vendors already here</Chip>
              <Chip pressed={hidePending} onClick={() => setHidePending((value) => !value)}>Hide invited</Chip>
            </div>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Sort">
              <Chip pressed={sort === "fit"} onClick={() => setSort("fit")}>Best fit</Chip>
              <Chip pressed={sort === "name"} onClick={() => setSort("name")}>Name</Chip>
              <Chip pressed={sort === "nearest"} onClick={() => setSort("nearest")}>Nearest</Chip>
            </div>
          </div>

          {openDays.length === 0 ? <p className="text-base text-muted-foreground">Add hours before you invite someone.</p> : null}
          {deskError ? <p className="text-base text-destructive">{deskError}</p> : null}
          {searchError ? <p className="text-base text-destructive">{searchError}</p> : null}
          {notice ? <p className="text-base text-muted-foreground">{notice}</p> : null}
          {searching && vendors.length ? <p className="text-base text-muted-foreground">Searching…</p> : null}

          <section className="min-w-0 border border-border bg-card">
            {vendors.length ? (
              <ul className="divide-y divide-border">
                {vendors.map((card) => {
                  const open = composer?.vendorId === card.id ? composer : null;
                  return (
                    <li key={card.id} className="grid gap-3 px-4 py-4">
                      <div className="flex items-start gap-3">
                        <StallEmblem src={card.logoUrl} name={card.name} kind="vendor" category={card.categories[0] ?? null} size="md" />
                        <div className="min-w-0">
                          <p className="text-base font-medium">
                            <Link href={`/vendors/${card.slug}`} className="underline decoration-border underline-offset-4 hover:decoration-foreground">
                              {card.name}
                            </Link>
                          </p>
                          <p className="mt-1 text-base text-muted-foreground">{reachCopy(card)}</p>
                          {card.sameCity || card.distanceKm != null ? (
                            <p className="mt-1 text-sm text-muted-foreground">
                              {card.sameCity ? "Same city" : null}
                              {card.sameCity && card.distanceKm != null ? " · " : null}
                              {card.distanceKm != null ? <span className="type-nums">{card.distanceKm} km</span> : null}
                            </p>
                          ) : null}
                        </div>
                      </div>
                      {card.about ? <p className="text-base">{card.about}</p> : null}
                      {card.categories.length ? (
                        <p className="text-base">{card.categories.map((slug) => PRODUCT_CATEGORY_LABELS[slug as ProductCategory] ?? slug).join(", ")}</p>
                      ) : null}
                      {card.products.length ? (
                        <ul className="grid gap-1">
                          {card.products.map((product, index) => (
                            <li key={`${product.name}-${index}`} className="flex flex-wrap gap-x-3 text-base">
                              <span>{product.name}</span>
                              {product.priceCents != null ? <span className="type-nums">{formatPrice(product.priceCents)}</span> : null}
                            </li>
                          ))}
                        </ul>
                      ) : null}
                      {card.halls.length ? (
                        <ul className="grid gap-1">
                          {card.halls.map((hall) => (
                            <li key={hall.slug} className="text-base">
                              <Link href={`/markets/${hall.slug}`} className="underline decoration-border underline-offset-4 hover:decoration-foreground">
                                {hall.name}
                              </Link>
                              {hall.city ? `, ${hall.city}` : null}
                              {hall.days.length ? ` · ${daysLabel(hall.days)}` : null}
                            </li>
                          ))}
                        </ul>
                      ) : null}
                      {card.weekdayOverlap ? <p className="text-sm text-muted-foreground">Already sells on a day you are open.</p> : null}
                      {card.inviteStatus === "declined" && card.inviteNote ? (
                        <p className="text-base">{card.inviteNote}</p>
                      ) : null}
                      <div className="flex flex-wrap gap-2">
                        {canInvite(card, openDays) ? (
                          <Button type="button" className={actionButton} onClick={() => openComposer(card)}>
                            Invite
                          </Button>
                        ) : null}
                        {card.inviteStatus === "pending" && card.inviteId ? (
                          <form action={withdraw}>
                            <input type="hidden" name="market_id" value={marketId} />
                            <input type="hidden" name="invite_id" value={card.inviteId} />
                            <Button type="submit" variant="outline" className={actionButton} disabled={withdrawPending}>
                              Withdraw invitation
                            </Button>
                          </form>
                        ) : null}
                      </div>
                      {open ? (
                        <InvitationForm
                          marketId={marketId}
                          vendorId={card.id}
                          openDays={openDays}
                          message={open.message}
                          days={open.days}
                          pending={invitePending}
                          action={invite}
                          onMessage={(message) => setComposer({ ...open, message })}
                          onDays={(days) => setComposer({ ...open, days })}
                          onCancel={() => setComposer(null)}
                        />
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="px-4 py-6 text-base text-muted-foreground">{searching ? "Searching…" : "No vendors match."}</p>
            )}
          </section>
        </div>
      )}
    </>
  );
}

function UnmetDemand({
  report,
  published,
  activePhrase,
  matches,
  matching,
  matchError,
  matchNotice,
  openDays,
  marketId,
  composer,
  invitePending,
  withdrawPending,
  invite,
  withdraw,
  onToggle,
  onOpen,
  onMessage,
  onDays,
  onCancel,
}: {
  report: ProductSearchReport | null;
  published: boolean;
  activePhrase: string | null;
  matches: VendorSearchCard[];
  matching: boolean;
  matchError: string | null;
  matchNotice: string | null;
  openDays: number[];
  marketId: string;
  composer: { vendorId: string; message: string; days: number[] } | null;
  invitePending: boolean;
  withdrawPending: boolean;
  invite: (payload: FormData) => void;
  withdraw: (payload: FormData) => void;
  onToggle: (phrase: string) => void;
  onOpen: (card: VendorSearchCard) => void;
  onMessage: (message: string) => void;
  onDays: (days: number[]) => void;
  onCancel: () => void;
}) {
  const phrases = published && report && !report.empty ? unmetDemandPhrases(report.unmatched ?? []) : [];
  const status = !published
    ? productSearchDraftCopy()
    : report == null
      ? productSearchUnavailableCopy()
      : report.empty
        ? productSearchEmptyCopy()
        : phrases.length === 0
          ? unmetDemandNoneCopy()
          : null;
  return (
    <section className="mb-4 min-w-0 border border-border bg-card" aria-label={UNMET_DEMAND_TITLE}>
      <div className="border-b border-border px-4 py-3">
        <h2>{UNMET_DEMAND_TITLE}</h2>
        <p className="mt-1 text-base text-muted-foreground">{unmetDemandLede()}</p>
      </div>
      {status ? <p className="px-4 py-4 text-base text-muted-foreground">{status}</p> : null}
      {phrases.length > 0 ? (
        <ul className="grid gap-3 px-4 py-4">
          {phrases.map((row) => {
            const label = unmetDemandLabel(row.phrase);
            const open = activePhrase === row.phrase;
            return (
              <li key={row.phrase} className="border border-border px-4 py-3">
                <div className="flex items-start justify-between gap-3">
                  <h3 className="min-w-0 break-words">{label}</h3>
                  <button
                    type="button"
                    aria-label={`Find vendors for ${label}`}
                    aria-expanded={open}
                    onClick={() => onToggle(row.phrase)}
                    className="inline-flex size-11 shrink-0 items-center justify-center text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                  >
                    <SearchMark size="row" />
                  </button>
                </div>
                <p className="mt-1 text-base text-muted-foreground">
                  <span className="type-nums">{formatAudienceCount(row.last30)}</span>
                  {row.last30 === 1 ? " unmatched search" : " unmatched searches"}
                </p>
                <button
                  type="button"
                  aria-expanded={open}
                  onClick={() => onToggle(row.phrase)}
                  className="mt-2 text-left text-base font-medium text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                >
                  Find matching vendors
                </button>
                {open ? (
                  <div className="mt-3 border-t border-border pt-3">
                    {matching ? <p className="text-base text-muted-foreground">Searching…</p> : null}
                    {matchError ? <p className="text-base text-destructive">{matchError}</p> : null}
                    {matchNotice ? <p className="text-base text-muted-foreground">{matchNotice}</p> : null}
                    {!matching && !matchError && !matchNotice && matches.length === 0 ? (
                      <p className="text-base text-muted-foreground">{unmetDemandNoMatchCopy()}</p>
                    ) : null}
                    {matches.length > 0 && openDays.length === 0 ? (
                      <p className="mb-3 text-base text-muted-foreground">Add hours before you invite someone.</p>
                    ) : null}
                    {matches.length > 0 ? (
                      <ul className="grid gap-4">
                        {matches.map((card) => {
                          const form = composer?.vendorId === card.id ? composer : null;
                          const lines = linesForPhrase(card, row.phrase);
                          return (
                            <li key={card.id} className="grid gap-2">
                              <div className="flex items-start gap-3">
                                <StallEmblem src={card.logoUrl} name={card.name} kind="vendor" category={card.categories[0] ?? null} size="md" />
                                <div className="min-w-0">
                                  <p className="text-base font-medium">
                                    <Link href={`/vendors/${card.slug}`} className="underline decoration-border underline-offset-4 hover:decoration-foreground">
                                      {card.name}
                                    </Link>
                                  </p>
                                  <p className="mt-1 text-base text-muted-foreground">{reachCopy(card)}</p>
                                  {card.sameCity || card.distanceKm != null ? (
                                    <p className="mt-1 text-sm text-muted-foreground">
                                      {card.sameCity ? "Same city" : null}
                                      {card.sameCity && card.distanceKm != null ? " · " : null}
                                      {card.distanceKm != null ? <span className="type-nums">{card.distanceKm} km</span> : null}
                                    </p>
                                  ) : null}
                                </div>
                              </div>
                              {lines.length > 0 ? (
                                <ul className="grid gap-1">
                                  {lines.map((product, index) => (
                                    <li key={`${product.name}-${index}`} className="flex flex-wrap gap-x-3 text-base">
                                      <span>{product.name}</span>
                                      {product.priceCents != null ? <span className="type-nums">{formatPrice(product.priceCents)}</span> : null}
                                    </li>
                                  ))}
                                </ul>
                              ) : null}
                              <div className="flex flex-wrap gap-2">
                                {canInvite(card, openDays) ? (
                                  <Button type="button" className={actionButton} onClick={() => onOpen(card)}>
                                    Invite
                                  </Button>
                                ) : null}
                                {card.inviteStatus === "pending" && card.inviteId ? (
                                  <form action={withdraw}>
                                    <input type="hidden" name="market_id" value={marketId} />
                                    <input type="hidden" name="invite_id" value={card.inviteId} />
                                    <Button type="submit" variant="outline" className={actionButton} disabled={withdrawPending}>
                                      Withdraw invitation
                                    </Button>
                                  </form>
                                ) : null}
                              </div>
                              {form ? (
                                <InvitationForm
                                  marketId={marketId}
                                  vendorId={card.id}
                                  openDays={openDays}
                                  message={form.message}
                                  days={form.days}
                                  pending={invitePending}
                                  action={invite}
                                  onMessage={onMessage}
                                  onDays={onDays}
                                  onCancel={onCancel}
                                  idPrefix="demand"
                                />
                              ) : null}
                            </li>
                          );
                        })}
                      </ul>
                    ) : null}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}
    </section>
  );
}
