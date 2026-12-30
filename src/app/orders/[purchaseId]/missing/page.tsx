import type { Metadata } from "next";
import { pageMeta } from "@/lib/seo";

export const metadata: Metadata = pageMeta({
  title: "Order link",
  path: "/orders",
  description: "This order link does not work.",
  index: false,
});

export default function MissingOrderLinkPage() {
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-10">
      <h1>This order link does not work</h1>
      <p className="mt-3 text-base text-muted-foreground">Ask for a new link from the receipt email, or sign in if the order is on your account.</p>
    </div>
  );
}
