import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { MarketPortalEditor } from "@/components/market-portal-editor";
import {
  DESK_PREVIEW_SCENES,
  deskPreviewListing,
  parseDeskPreviewScene,
  type DeskPreviewScene,
} from "@/app/preview/_lib/market-desk-preview";

export const metadata: Metadata = {
  title: "Market desk",
  robots: { index: false, follow: false },
};

function sceneHref(scene: DeskPreviewScene) {
  return scene === "week" ? "/preview/market-portal" : `/preview/market-portal?scene=${scene}`;
}

function PreviewBar({ scene }: { scene: DeskPreviewScene }) {
  return (
    <div className="border-b-2 border-board bg-board text-chalk">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-4 py-2 sm:px-6">
        <p className="text-sm font-medium">Market desk preview. Nothing here is saved.</p>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
          {DESK_PREVIEW_SCENES.map((item) => (
            <Link
              key={item.id}
              href={sceneHref(item.id)}
              aria-current={item.id === scene ? "page" : undefined}
              className={item.id === scene ? "underline underline-offset-4" : "text-chalk/80 hover:text-chalk hover:underline"}
            >
              {item.label}
            </Link>
          ))}
        </div>
      </div>
    </div>
  );
}

export default async function MarketPortalPreviewPage({
  searchParams,
}: {
  searchParams: Promise<{ scene?: string }>;
}) {
  const params = await searchParams;
  const scene = parseDeskPreviewScene(params.scene);
  return (
    <>
      <PreviewBar scene={scene} />
      <div className="mx-auto w-full max-w-6xl">
        <Suspense
          fallback={<p className="px-4 py-10 text-base text-muted-foreground sm:px-6">Loading the market desk.</p>}
        >
          <MarketPortalEditor
            key={scene}
            listing={deskPreviewListing(scene)}
            basePath="/preview/market-portal"
            now={new Date().toISOString()}
            preview
          />
        </Suspense>
      </div>
    </>
  );
}
