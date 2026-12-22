import type { Metadata } from "next";
import { ImportFrame } from "@/components/imports/import-frame";

export const metadata: Metadata = {
  title: "Check a spreadsheet",
  robots: { index: false, follow: false },
};

/** The frame only receives data from the editor. Its API routes enforce access. */
export default function OwnerImportPage() {
  return <ImportFrame />;
}
