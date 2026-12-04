import { userFromAppRequest } from "@/lib/app-auth";
import { startAppCheckout } from "@/lib/app-checkout";
import { appJson, appOptions } from "@/lib/app-cors";
import { APP_CHECKOUT_OPEN } from "@/lib/selling";

export const dynamic = "force-dynamic";

export function OPTIONS() {
  return appOptions();
}

export async function POST(request: Request) {
  if (!APP_CHECKOUT_OPEN) return appJson({ error: "Checkout is not open in the app yet." }, 503);
  const user = await userFromAppRequest(request);
  if (!user) return appJson({ error: "Sign in first." }, 401);
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return appJson({ error: "That bag is missing." }, 400);
  }
  const result = await startAppCheckout(user, body);
  if (result.error && !result.purchaseId) return appJson({ error: result.error }, 400);
  return appJson(result);
}
