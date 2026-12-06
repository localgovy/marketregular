"use client";

import { useEffect, useState } from "react";
import { VendorAtlas } from "@/components/vendor-atlas";
import { previewShopperPage } from "@/app/preview/vendor-portal/shopper/actions";
import { readVendorPreview } from "@/app/preview/_lib/vendor-portal-mock-data";
import type { VendorAtlasData } from "@/lib/vendor-atlas-data";

export function ShopperPreview() {
  const [data, setData] = useState<VendorAtlasData | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancel = false;
    previewShopperPage(readVendorPreview())
      .then((next) => {
        if (!cancel) setData(next);
      })
      .catch(() => {
        if (!cancel) setFailed(true);
      });
    return () => {
      cancel = true;
    };
  }, []);

  if (failed) {
    return (
      <p className="mx-auto w-full max-w-3xl px-4 py-10 text-base">
        The vendor page could not be opened. Go back and try Preview storefront again.
      </p>
    );
  }
  if (!data) {
    return (
      <p className="mx-auto w-full max-w-3xl px-4 py-10 text-base text-muted-foreground">
        Opening the vendor page.
      </p>
    );
  }
  return <VendorAtlas key={data.vendor.slug} data={data} />;
}
