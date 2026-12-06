import type { Metadata } from "next";
import { Suspense } from "react";
import { VendorPortalMock } from "@/app/preview/_components/vendor-portal-mock";
import { parseScene } from "@/app/preview/_lib/vendor-portal-mock-data";

export const metadata: Metadata = {
  title: "Vendor portal",
  robots: { index: false, follow: false },
};

export default async function VendorPortalPreviewPage({
  searchParams,
}: {
  searchParams: Promise<{ scene?: string }>;
}) {
  const params = await searchParams;
  const scene = parseScene(params.scene);
  return (
    <Suspense
      fallback={
        <p className="mx-auto w-full max-w-3xl px-4 py-10 text-base text-muted-foreground">Loading the vendor portal.</p>
      }
    >
      <VendorPortalMock key={scene} scene={scene} />
    </Suspense>
  );
}
