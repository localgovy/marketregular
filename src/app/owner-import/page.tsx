import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ImportFrame } from "@/components/imports/import-frame";
import { importPreviewFlagOn } from "@/lib/imports/server/flags";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Check a spreadsheet",
  robots: { index: false, follow: false },
};

/** The frame only receives data from the editor. Its API routes enforce access. */
export default function OwnerImportPage() {
  if (!importPreviewFlagOn()) notFound();
  return <ImportFrame />;
}
