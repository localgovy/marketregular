import type { Metadata } from "next";
import { ShopperPreview } from "@/app/preview/vendor-portal/shopper/shopper-preview";

export const metadata: Metadata = {
  title: "Field & Flour",
  robots: { index: false, follow: false },
};

export default function FieldAndFlourShopperPage() {
  return <ShopperPreview />;
}
