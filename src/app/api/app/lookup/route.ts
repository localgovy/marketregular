import { appJson, appOptions } from "@/lib/app-cors";
import { lookupAppSaves } from "@/lib/app-catalog";
import { takeBrowseSlot } from "@/lib/mail-limit";

export const dynamic = "force-dynamic";

export function OPTIONS() {
  return appOptions();
}

export async function POST(request: Request) {
  if (!(await takeBrowseSlot())) return appJson({ error: "Too many requests. Try again later." }, 429);
  let body: { markets?: unknown; vendors?: unknown };
  try {
    body = (await request.json()) as { markets?: unknown; vendors?: unknown };
  } catch {
    return appJson({ error: "That list is missing." }, 400);
  }
  const markets = Array.isArray(body.markets) ? body.markets.filter((item): item is string => typeof item === "string") : [];
  const vendors = Array.isArray(body.vendors) ? body.vendors.filter((item): item is string => typeof item === "string") : [];
  try {
    return appJson(await lookupAppSaves(markets, vendors));
  } catch {
    return appJson({ error: "Could not load saved places." }, 500);
  }
}
