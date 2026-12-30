import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { canOpenPurchase } from "@/lib/order-access";
import { confirmWebCharge } from "@/lib/web-cart";
import { OrderPurchase } from "@/components/order-purchase";
import { pageMeta } from "@/lib/seo";
import { loadWebPurchase } from "@/lib/web-cart";
import { createAuthedServerClient } from "@/lib/supabase/server";
import { isUuid } from "@/lib/vendor-portal";

export const dynamic = "force-dynamic";

export const metadata: Metadata = pageMeta({
  title: "Order",
  path: "/orders",
  description: "Your MarketRegular order.",
  index: false,
});

export default async function OrderPage({
  params,
  searchParams,
}: {
  params: Promise<{ purchaseId: string }>;
  searchParams: Promise<{ session_id?: string; charge?: string }>;
}) {
  const { purchaseId } = await params;
  const query = await searchParams;
  if (!isUuid(purchaseId)) notFound();
  if (!(await canOpenPurchase(purchaseId))) notFound();
  let checking = false;
  if (query.session_id && query.charge) {
    try {
      await confirmWebCharge(purchaseId, query.charge, query.session_id);
    } catch {
      checking = true;
    }
    checking = true;
  }
  const loaded = await loadWebPurchase(purchaseId);
  if (!loaded) notFound();
  const { user } = await createAuthedServerClient();
  if (query.session_id && query.charge) {
    const charge = loaded.charges.find((row) => row.id === query.charge);
    checking = charge?.status === "pending" || charge?.status === "expired";
  }
  return <OrderPurchase purchaseId={purchaseId} loaded={loaded} signedIn={Boolean(user)} checking={checking} />;
}
