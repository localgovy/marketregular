import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { siteCopy } from "@/content/site-copy";
import { pageMeta } from "@/lib/seo";
import type { Metadata } from "next";

export const dynamic = "force-dynamic";

export const metadata: Metadata = pageMeta({
  title: siteCopy["/account/retry"].title,
  path: "/account/retry",
  description: siteCopy["/account/retry"].description,
  index: false,
});

export default function AccountRetryPage() {
  return (
    <div className="mx-auto max-w-lg px-4 py-20">
      <h1>{siteCopy["/account/retry"].h1}</h1>
      <p className="type-lede mt-3 text-muted-foreground">{siteCopy["/account/retry"].lede}</p>
      <Link href="/account" className={`${buttonVariants()} mt-6`}>
        {siteCopy["/account/retry"].tryAgain}
      </Link>
    </div>
  );
}
