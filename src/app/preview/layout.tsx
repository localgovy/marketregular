import { ClaimedNamesProvider } from "@/components/claimed-names";
import { claimedListingSlugs } from "@/lib/claimed-listing-slugs";

export default async function PreviewLayout({ children }: { children: React.ReactNode }) {
  const slugs = await claimedListingSlugs();
  return <ClaimedNamesProvider slugs={slugs}>{children}</ClaimedNamesProvider>;
}
