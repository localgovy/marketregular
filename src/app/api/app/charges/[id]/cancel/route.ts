import { userFromAppRequest } from "@/lib/app-auth";
import { cancelAppCharge } from "@/lib/app-checkout";
import { appJson, appOptions } from "@/lib/app-cors";

export const dynamic = "force-dynamic";

export function OPTIONS() {
  return appOptions();
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await userFromAppRequest(request);
  if (!user) return appJson({ error: "Sign in first." }, 401);
  const { id } = await context.params;
  const result = await cancelAppCharge(user.id, id);
  if (result.error) return appJson(result, 400);
  return appJson(result);
}
