import { userFromAppRequest } from "@/lib/app-auth";
import { listAppPurchases } from "@/lib/app-checkout";
import { appJson, appOptions } from "@/lib/app-cors";

export const dynamic = "force-dynamic";

export function OPTIONS() {
  return appOptions();
}

export async function GET(request: Request) {
  const user = await userFromAppRequest(request);
  if (!user) return appJson({ error: "Sign in first." }, 401);
  const purchases = await listAppPurchases(user.id);
  return appJson({ purchases });
}
