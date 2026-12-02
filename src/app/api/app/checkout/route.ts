import { userFromAppRequest } from "@/lib/app-auth";
import { startAppCheckout } from "@/lib/app-checkout";
import { appJson, appOptions } from "@/lib/app-cors";

export const dynamic = "force-dynamic";

export function OPTIONS() {
  return appOptions();
}

export async function POST(request: Request) {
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
