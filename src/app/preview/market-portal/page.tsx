import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { MarketPortalMock } from "@/app/preview/_components/market-portal-mock";
import { PREVIEW_SCENES, parseScene, type Scene } from "@/app/preview/_lib/market-portal-mock-data";

export const metadata: Metadata = {
  title: "Market desk",
  robots: { index: false, follow: false },
};

function sceneHref(scene: Scene) {
  return scene === "week" ? "/preview/market-portal" : `/preview/market-portal?scene=${scene}`;
}

function PreviewBar({ scene }: { scene: Scene }) {
  return (
    <div className="border-b-2 border-board bg-board text-chalk">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-4 py-2 sm:px-6">
        <p className="text-sm font-medium">Market desk preview</p>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
          {PREVIEW_SCENES.map((item) => (
            <Link
              key={item.id}
              href={sceneHref(item.id)}
              aria-current={item.id === scene ? "page" : undefined}
              className={
                item.id === scene
                  ? "underline underline-offset-4"
                  : "text-chalk/80 hover:text-chalk hover:underline"
              }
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
  const scene = parseScene(params.scene);
  return (
    <>
      <PreviewBar scene={scene} />
      <Suspense
        fallback={
          <p className="mx-auto w-full max-w-3xl px-4 py-10 text-base text-muted-foreground">Loading the market desk.</p>
        }
      >
        <MarketPortalMock key={scene} scene={scene} />
      </Suspense>
    </>
  );
}
