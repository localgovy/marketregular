import { Suspense } from "react";
import type { Metadata } from "next";
import { ProductsPreview } from "@/app/preview/_components/products-preview";
import { SITE_NAME } from "@/lib/constants";

export const metadata: Metadata = {
  title: { absolute: `Products preview · ${SITE_NAME}` },
  robots: { index: false, follow: false },
};

export default async function ProductsPreviewPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await searchParams;
  return (
    <Suspense fallback={<p className="px-4 py-5 text-base">Loading products</p>}>
      <ProductsPreview />
    </Suspense>
  );
}
