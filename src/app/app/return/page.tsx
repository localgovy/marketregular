import { AppReturnLink } from "@/components/app-return-link";
import { SITE_NAME } from "@/lib/constants";
import { pageMeta } from "@/lib/seo";
import type { Metadata } from "next";

export const dynamic = "force-dynamic";

export const metadata: Metadata = pageMeta({
  title: "Back to the app",
  path: "/app/return",
  description: "Return to the MarketRegular app after checkout.",
  index: false,
});

export default async function AppCheckoutReturn({
  searchParams,
}: {
  searchParams: Promise<{ purchase?: string; charge?: string; session_id?: string; cancelled?: string }>;
}) {
  const params = await searchParams;
  const purchase = params.purchase ?? "";
  const query = new URLSearchParams();
  if (params.charge) query.set("charge", params.charge);
  if (params.session_id) query.set("session_id", params.session_id);
  if (params.cancelled) query.set("cancelled", params.cancelled);
  const target = purchase ? `marketregular://purchases/${encodeURIComponent(purchase)}?${query.toString()}` : "marketregular://bag";
  return (
    <main className="mx-auto max-w-lg px-4 py-16">
      <h1 className="font-heading text-3xl">{params.cancelled ? "Payment cancelled" : "Back to the app"}</h1>
      <p className="mt-3 text-muted-foreground">
        {params.cancelled
          ? "That stall was not paid. The rest of the bag is still in the app."
          : `${SITE_NAME} is sending you back to the receipt.`}
      </p>
      <p className="mt-6">
        <AppReturnLink target={target} cancelled={Boolean(params.cancelled)} />
      </p>
    </main>
  );
}
