"use client";

import { useActionState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { cancelBuyerOrder, reportBuyerNoShow } from "@/app/actions/selling";
import { Button } from "@/components/ui/button";

export function OrderCancel({ orderId, intent = "cancel" }: { orderId: string; intent?: "cancel" | "noshow" }) {
  const router = useRouter();
  const [state, action, pending] = useActionState(
    (_prev: { error: string | null; message?: string } | undefined, formData: FormData) =>
      intent === "noshow" ? reportBuyerNoShow(formData) : cancelBuyerOrder(formData),
    undefined,
  );
  useEffect(() => {
    if (state?.message) router.refresh();
  }, [state, router]);
  return (
    <form action={action} className="mt-6 grid gap-2">
      <input type="hidden" name="order_id" value={orderId} />
      {state?.error ? <p className="text-sm text-destructive">{state.error}</p> : null}
      {state?.message ? <p className="text-sm text-muted-foreground">{state.message}</p> : null}
      <Button type="submit" variant="outline" className="w-fit" disabled={pending}>
        {pending ? "Sending…" : intent === "noshow" ? "The vendor was not there" : "Cancel"}
      </Button>
    </form>
  );
}
