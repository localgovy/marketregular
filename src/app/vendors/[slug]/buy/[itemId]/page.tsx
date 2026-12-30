import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { BackButton } from "@/components/back-button";
import { BuyForm } from "@/components/buy-form";
import { MenuItemPhoto } from "@/components/menu-item-photo";
import { formatPrice } from "@/lib/format";
import { menuItemPhotoUrl } from "@/lib/menu-item-photo-url";
import { VENDOR_SALES_OPEN } from "@/lib/selling";
import { loadSellable, loadStallPickupOptions } from "@/lib/stall-payments";
import { stripeChargesConfigured } from "@/lib/stripe";
import { pageMeta } from "@/lib/seo";
import { createAuthedServerClient } from "@/lib/supabase/server";
import { isUuid } from "@/lib/vendor-portal";
import { copyText, siteCopy } from "@/content/site-copy";

export const dynamic = "force-dynamic";

export const metadata: Metadata = pageMeta({
  title: siteCopy["/vendors/[slug]/buy/[itemId]"].title,
  path: "/vendors",
  description: copyText(siteCopy["/vendors/[slug]/buy/[itemId]"].description),
  index: false,
});

const pickupTime = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Toronto",
  dateStyle: "medium",
  timeStyle: "short",
});

export default async function BuyItemPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string; itemId: string }>;
  searchParams: Promise<{ cancelled?: string }>;
}) {
  const { slug, itemId } = await params;
  const query = await searchParams;
  if (!isUuid(itemId) || !VENDOR_SALES_OPEN) notFound();
  const { webCartOpenFor } = await import("@/lib/checkout-mode");
  const itemPreview = await loadSellable(slug, itemId);
  if (itemPreview && (await webCartOpenFor(itemPreview.vendor_id))) {
    redirect(`/vendors/${slug}?item=${itemId}`);
  }
  const { user } = await createAuthedServerClient();
  if (!user) redirect(`/login?next=${encodeURIComponent(`/vendors/${slug}/buy/${itemId}`)}`);
  const item = await loadSellable(slug, itemId);
  if (!item) notFound();
  if (!item.reserve && !stripeChargesConfigured()) notFound();
  const markets = (await loadStallPickupOptions(item.vendor_id, item.reserve)).map((market) => ({
    ...market,
    place: market.place,
    // Send the rendered label once; Chrome and Node can format the same range differently.
    pickup: market.pickup ? {
      ...market.pickup,
      label: pickupTime.formatRange(new Date(market.pickup.startsAt), new Date(market.pickup.endsAt)),
    } : null,
  }));
  const cancelled = query.cancelled === "1";
  const price = formatPrice(item.price_cents);

  const photo = menuItemPhotoUrl(item.image_url, item.id);

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-10">
      <BackButton href={`/vendors/${slug}`} />
      {photo ? (
        <div className="flex items-start gap-3">
          <MenuItemPhoto url={photo} menuId={item.id} />
          <div className="min-w-0">
            <h1>{item.name}</h1>
            <p className="type-lede mt-2 text-muted-foreground">{item.vendor_name}</p>
            {item.reserve ? (
            <p className="mt-3 text-base text-muted-foreground">Pay at the vendor</p>
          ) : price ? (
            <p className="type-nums mt-3 text-base">{price}</p>
          ) : null}
          </div>
        </div>
      ) : (
        <>
          <h1>{item.name}</h1>
          <p className="type-lede mt-2 text-muted-foreground">{item.vendor_name}</p>
          {item.reserve ? (
            <p className="mt-3 text-base text-muted-foreground">Pay at the vendor</p>
          ) : price ? (
            <p className="type-nums mt-3 text-base">{price}</p>
          ) : null}
        </>
      )}
      <p className="mt-6 text-base text-muted-foreground">
        Sold by {item.vendor_name}.
        {item.vendor_phone ? <> Phone {item.vendor_phone}.</> : " This vendor has not published a phone number. An order over $50 cannot be paid until they do."}
        {item.vendor_email ? <> {item.vendor_email}.</> : null}
        {" "}Pickup is at the market you choose. That market is the place of this sale. Prices are in Canadian dollars.
      </p>
      <BuyForm
        key={`${item.id}:${cancelled}`}
        vendorSlug={slug}
        itemId={item.id}
        initialAttemptId={randomUUID()}
        priceCents={item.price_cents}
        offers={{
          pickup: item.offer_pickup,
          preorder: item.offer_preorder,
        }}
        terms={item.offer_terms}
        cancelled={cancelled}
        markets={markets}
        reserve={item.reserve}
      />
    </div>
  );
}
