import { appJson, appOptions } from "@/lib/app-cors";
import { getAppVendor } from "@/lib/app-catalog";

export const dynamic = "force-dynamic";

export function OPTIONS() {
  return appOptions();
}

export async function GET(_request: Request, context: { params: Promise<{ slug: string }> }) {
  const { slug } = await context.params;
  try {
    const vendor = await getAppVendor(slug);
    if (!vendor) return appJson({ error: "That stall is not listed." }, 404);
    return appJson({ vendor });
  } catch {
    return appJson({ error: "Could not load that stall." }, 500);
  }
}
