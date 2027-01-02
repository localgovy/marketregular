import { appJson, appOptions } from "@/lib/app-cors";
import { getAppMarket } from "@/lib/app-catalog";
import { takeBrowseSlot } from "@/lib/mail-limit";

export const dynamic = "force-dynamic";

export function OPTIONS() {
  return appOptions();
}

export async function GET(_request: Request, context: { params: Promise<{ slug: string }> }) {
  const { slug } = await context.params;
  if (!(await takeBrowseSlot())) return appJson({ error: "Too many requests. Try again later." }, 429);
  try {
    const market = await getAppMarket(slug);
    if (!market) return appJson({ error: "That market is not listed." }, 404);
    return appJson({ market });
  } catch {
    return appJson({ error: "Could not load that market." }, 500);
  }
}
