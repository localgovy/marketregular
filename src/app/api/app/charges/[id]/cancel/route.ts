import { userFromAppRequest } from "@/lib/app-auth";
import { cancelAppCharge } from "@/lib/app-checkout";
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
  const result = await cancelAppCharge(user.id, id);
  if (result.error) return appJson(result, 400);
  return appJson(result);
}
