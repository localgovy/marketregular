import type { Metadata } from "next";
import { IconLab } from "../_icons/icon-lab";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Icon systems",
  robots: { index: false, follow: false },
};

export default function IconSystemsPreviewPage() {
  return <IconLab />;
}
