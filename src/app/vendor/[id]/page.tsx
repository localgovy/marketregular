import { notFound, redirect } from "next/navigation";
import { BackButton } from "@/components/back-button";
import { VendorPortalEditor } from "@/components/vendor-portal-editor";
import { settleStallFeeReturn } from "@/app/actions/selling";
import { loadVendorPortal } from "@/app/actions/vendor-portal";
import { loadVendorInviteInbox } from "@/app/actions/vendor-invites";
import { loadOpenMarketOpportunities } from "@/lib/load-market-opportunities";
import { copyText, siteCopy } from "@/content/site-copy";
import { refreshStallCapabilities, sweepOrderDeadlines } from "@/lib/stall-payments";
import { VENDOR_SALES_OPEN } from "@/lib/selling";
import { stripeChargesConfigured, stripeConnectConfigured } from "@/lib/stripe";
import { pageMeta } from "@/lib/seo";
import { UNAFFILIATED_VENDOR_SLUGS } from "@/lib/unaffiliated-vendors";
import { isUuid } from "@/lib/vendor-portal";
import { SITE_NAME } from "@/lib/constants";
import { loadListingAudience, loadProductSearchReport } from "@/lib/load-listing-audience";
import { importPreviewEnabled, importPriceWritesEnabled } from "@/lib/imports/server/flags";
import { vendorTermsCurrent } from "@/lib/record-terms-acceptance";
import { createAuthedServerClient } from "@/lib/supabase/server";
import type { Metadata } from "next";

export const dynamic = "force-dynamic";

export const metadata: Metadata = pageMeta({
  title: siteCopy["/vendor/[id]"].title,
  path: "/vendor",
  description: copyText(siteCopy["/vendor/[id]"].description),
  index: false,
});

export default async function VendorEditorPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ fee?: string; session_id?: string; view?: string }>;
}) {
  const { id: rawId } = await params;
  const id = rawId.toLowerCase();
  const query = await searchParams;
  if (!isUuid(id)) notFound();

  if (query.fee === "paid" && query.session_id) {
    await settleStallFeeReturn(id, query.session_id);
  }

  let portal = await loadVendorPortal();
  if (!portal.signedIn) redirect(`/login?next=${encodeURIComponent(`/vendor/${id}`)}`);
  if (portal.error) {
    return (
      <div className="mx-auto w-full max-w-3xl px-4 py-10">
        <BackButton href="/vendor" />
        <h1>{siteCopy["/vendor/[id]"].unavailableTitle}</h1>
        <p className="type-lede mt-2 text-muted-foreground">
          {siteCopy["/vendor/[id]"].unavailable}
        </p>
      </div>
    );
  }

  let listing = portal.listings.find((row) => row.id === id);
  if (!listing) redirect("/vendor?error=access");
  try {
    await sweepOrderDeadlines(new Date(), listing.id);
  } catch (error) {
    console.error("vendor order sweep", listing.id, error instanceof Error ? error.message : "failed");
  }
  const setupError: string | null = null;
  if (
    VENDOR_SALES_OPEN &&
    listing.selling_approved &&
    listing.payments_started &&
    stripeChargesConfigured()
  ) {
    try {
      await refreshStallCapabilities(id);
    } catch (err) {
      console.error("vendor capabilities", err instanceof Error ? err.message : "stripe");
    }
    portal = await loadVendorPortal();
    listing = portal.listings.find((row) => row.id === id) ?? listing;
  }

  const feeNote =
    query.fee === "cancelled"
      ? "Stripe setup was not finished. You can start it again."
      : query.fee === "paid"
        ? `The ${SITE_NAME} fee comes out of each paid order.`
        : null;
  const view =
    query.view === "analytics" ||
    query.view === "orders" ||
    query.view === "products" ||
    query.view === "markets" ||
    query.view === "opportunities" ||
    query.view === "inbox" ||
    query.view === "profile" ||
    query.view === "payments"
      ? query.view
      : "today";
  const opportunities =
    view === "opportunities"
      ? await loadOpenMarketOpportunities(
          listing.menus.flatMap((item) => (item.product_category ? [item.product_category] : [])),
        )
      : [];
  const [inbox, session, audience, search] = await Promise.all([
    loadVendorInviteInbox(id),
    createAuthedServerClient(),
    loadListingAudience("vendor", id),
    loadProductSearchReport("vendor", id),
  ]);
  const termsAccepted = session.user ? await vendorTermsCurrent(session.user.id) : false;

  return (
    <VendorPortalEditor
      listing={listing}
      staysWithoutHall={UNAFFILIATED_VENDOR_SLUGS.has(listing.slug)}
      paymentsConfigured={stripeConnectConfigured()}
      feeNote={feeNote}
      view={view}
      opportunities={opportunities}
      invites={inbox.invites}
      invitesOpen={inbox.invitesOpen}
      invitesKnown={inbox.known}
      inboxError={inbox.error}
      fee={query.fee ?? null}
      setupError={setupError}
      now={new Date().toISOString()}
      termsAccepted={termsAccepted}
      audience={audience}
      search={search}
      importPreview={importPreviewEnabled(id)}
      importWrites={importPriceWritesEnabled(id)}
    />
  );
}
