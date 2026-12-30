import { canOpenPurchase } from "@/lib/order-access";
import { orderCalendar } from "@/lib/order-calendar";
import { loadWebPurchase } from "@/lib/web-cart";
import { isUuid } from "@/lib/vendor-portal";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, context: { params: Promise<{ purchaseId: string }> }) {
  const { purchaseId } = await context.params;
  if (!isUuid(purchaseId) || !(await canOpenPurchase(purchaseId))) {
    return new Response("Not found", { status: 404 });
  }
  const loaded = await loadWebPurchase(purchaseId);
  if (!loaded) return new Response("Not found", { status: 404 });
  return new Response(orderCalendar(loaded), {
    headers: {
      "content-type": "text/calendar; charset=utf-8",
      "cache-control": "no-store",
      "content-disposition": "attachment; filename=pickup.ics",
    },
  });
}
