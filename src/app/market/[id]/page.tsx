import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { BackButton } from "@/components/back-button";
import { MarketPortalEditor } from "@/components/market-portal-editor";
import { importPreviewEnabled } from "@/lib/imports/server/flags";
import { loadMarketPortal } from "@/app/actions/market-portal";
import { loadListingAudience, loadProductSearchReport } from "@/lib/load-listing-audience";
import { openMarketApplyHref } from "@/lib/open-market-apply";
import { copyText, siteCopy } from "@/content/site-copy";
import { pageMeta } from "@/lib/seo";
import { isUuid } from "@/lib/vendor-portal";
import type { Metadata } from "next";

export const dynamic = "force-dynamic";

export const metadata: Metadata = pageMeta({
  title: siteCopy["/market/[id]"].title,
  path: "/market",
  description: copyText(siteCopy["/market/[id]"].description),
  index: false,
});

export default async function MarketEditorPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id: rawId } = await params;
  const id = rawId.toLowerCase();
  if (!isUuid(id)) notFound();

  const portal = await loadMarketPortal();
  if (!portal.signedIn) redirect(`/login?next=${encodeURIComponent(`/market/${id}`)}`);
  if (portal.error) {
    return (
      <div className="mx-auto w-full max-w-3xl px-4 py-10">
        <BackButton href="/market" />
        <h1>{siteCopy["/market/[id]"].unavailableTitle}</h1>
        <p className="type-lede mt-2 text-muted-foreground">
          {siteCopy["/market/[id]"].unavailable}
        </p>
      </div>
    );
  }

  const listing = portal.listings.find((row) => row.id === id);
  if (!listing) redirect("/market?error=access");
  const [audience, search, applyHref] = await Promise.all([
    loadListingAudience("market", id),
    loadProductSearchReport("market", id),
    openMarketApplyHref(id),
  ]);

  return (
    <div className="mx-auto w-full max-w-6xl py-6">
      <div className="px-4 sm:px-6">
        <BackButton href="/market" />
      </div>
      <Suspense fallback={<p className="mt-6 px-4 text-base text-muted-foreground sm:px-6">Loading your market.</p>}>
        <MarketPortalEditor
          listing={listing}
          now={new Date().toISOString()}
          audience={audience}
          search={search}
          applyOpen={applyHref != null}
          importPreview={importPreviewEnabled(id)}
        />
      </Suspense>
    </div>
  );
}
