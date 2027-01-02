import { userFromAppRequest } from "@/lib/app-auth";
import { startAppCheckout } from "@/lib/app-checkout";
import { appJson, appOptions } from "@/lib/app-cors";
import { clientIp, hashMailKey, releaseMailSlot, takeMailSlot } from "@/lib/mail-limit";
import { APP_CHECKOUT_OPEN } from "@/lib/selling";
import { createServiceClient } from "@/lib/supabase/admin";
import { writableUserError } from "@/lib/writable-user";

export const dynamic = "force-dynamic";

export function OPTIONS() {
  return appOptions();
}

export async function POST(request: Request) {
  if (!APP_CHECKOUT_OPEN) return appJson({ error: "Checkout is not open in the app yet." }, 503);
  const user = await userFromAppRequest(request);
  if (!user) return appJson({ error: "Sign in first." }, 401);
  const owed = writableUserError(user);
  if (owed) return appJson({ error: owed }, owed === "Sign in first." ? 401 : 403);
  const db = createServiceClient();
  if (!db) return appJson({ error: "Checkout is not available right now." }, 503);
  const ip = await clientIp();
  const ipKey = hashMailKey(`checkout-ip:${ip}`);
  if (!(await takeMailSlot(db, "checkout_ip", [ipKey]))) {
    return appJson({ error: "Too many checkout attempts. Try again later." }, 429);
  }
  const email = (user.email ?? "").trim().toLowerCase();
  const emailKey = hashMailKey(`checkout:${email || user.id}`);
  if (!(await takeMailSlot(db, "checkout", [emailKey]))) {
    await releaseMailSlot(db, "checkout_ip", [ipKey]);
    return appJson({ error: "Too many checkout attempts. Try again later." }, 429);
  }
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
