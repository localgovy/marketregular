import { userFromAppRequest } from "@/lib/app-auth";
import { getAppPurchase } from "@/lib/app-checkout";
import { appJson, appOptions } from "@/lib/app-cors";
import { writableUserError } from "@/lib/writable-user";

export const dynamic = "force-dynamic";

export function OPTIONS() {
  return appOptions();
}

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await userFromAppRequest(request);
  if (!user) return appJson({ error: "Sign in first." }, 401);
  const owed = writableUserError(user);
  if (owed) return appJson({ error: owed }, owed === "Sign in first." ? 401 : 403);
  const { id } = await context.params;
  const purchase = await getAppPurchase(user.id, id);
  if (!purchase) return appJson({ error: "That purchase is missing." }, 404);
  return appJson({ purchase });
}
