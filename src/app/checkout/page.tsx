import type { Metadata } from "next";
import { CheckoutForm } from "@/components/checkout-form";
import { pageMeta } from "@/lib/seo";
import { createAuthedServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export const metadata: Metadata = pageMeta({
  title: "Checkout",
  path: "/checkout",
  description: "Review pickup and pay each vendor.",
  index: false,
});

export default async function CheckoutPage() {
  const { user } = await createAuthedServerClient();
  const email = typeof user?.email === "string" ? user.email : "";
  const pickupName = typeof user?.user_metadata?.full_name === "string" ? user.user_metadata.full_name : "";
  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-8">
      <h1>Checkout</h1>
      <p className="type-lede mt-2 text-muted-foreground">Each vendor is paid separately. Pickup is at the stall.</p>
      <CheckoutForm pickupName={pickupName} email={email} />
    </div>
  );
}
