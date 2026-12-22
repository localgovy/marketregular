import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ImportFrame } from "@/components/imports/import-frame";
import { SITE_NAME } from "@/lib/constants";
import { cedarMarket, honeyVendor } from "@/lib/imports/fixtures";

export const metadata: Metadata = {
  title: "Check a spreadsheet",
  description: `Review a spreadsheet for a ${SITE_NAME} listing. The cells stay in the browser.`,
  robots: { index: false, follow: false },
};

export default function SmartImportPreviewPage() {
  if (process.env.NODE_ENV !== "development") notFound();
  return <ImportFrame fixture={{ market: cedarMarket(), vendor: honeyVendor() }} />;
}
