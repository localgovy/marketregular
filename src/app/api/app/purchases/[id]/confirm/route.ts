import { userFromAppRequest } from "@/lib/app-auth";
import { confirmAppCharge } from "@/lib/app-checkout";
import { appJson, appOptions } from "@/lib/app-cors";
import { APP_CHECKOUT_OPEN } from "@/lib/selling";
import { writableUserError } from "@/lib/writable-user";

export const dynamic = "force-dynamic";

export function OPTIONS() {
  return appOptions();
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!APP_CHECKOUT_OPEN) return appJson({ error: "Checkout is not open in the app yet." }, 503);
  const user = await userFromAppRequest(request);
  if (!user) return appJson({ error: "Sign in first." }, 401);
  const owed = writableUserError(user);
  if (owed) return appJson({ error: owed }, owed === "Sign in first." ? 401 : 403);
  const { id } = await context.params;
  let body: { chargeId?: unknown; sessionId?: unknown };
  try {
    body = (await request.json()) as { chargeId?: unknown; sessionId?: unknown };
  } catch {
    return appJson({ error: "That payment is missing." }, 400);
  }
  if (typeof body.chargeId !== "string" || typeof body.sessionId !== "string") {
    return appJson({ error: "That payment is missing." }, 400);
  }
  try {
    const result = await confirmAppCharge(user.id, id, body.chargeId, body.sessionId);
    if (result.error) return appJson(result, 400);
    return appJson(result);
  } catch {
    return appJson({ error: "Could not confirm that payment." }, 500);
  }
}
