import { userFromAppRequest } from "@/lib/app-auth";
import { listAppPurchases } from "@/lib/app-checkout";
import { appJson, appOptions } from "@/lib/app-cors";
import { writableUserError } from "@/lib/writable-user";

export const dynamic = "force-dynamic";

export function OPTIONS() {
  return appOptions();
}

export async function GET(request: Request) {
  const user = await userFromAppRequest(request);
  if (!user) return appJson({ error: "Sign in first." }, 401);
  const owed = writableUserError(user);
  if (owed) return appJson({ error: owed }, owed === "Sign in first." ? 401 : 403);
  const purchases = await listAppPurchases(user.id);
  return appJson({ purchases });
}
