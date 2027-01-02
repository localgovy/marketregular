import { appJson, appOptions } from "@/lib/app-cors";
import { searchAppProducts } from "@/lib/app-catalog";
import { takeBrowseSlot } from "@/lib/mail-limit";

export const dynamic = "force-dynamic";

export function OPTIONS() {
  return appOptions();
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  if (!(await takeBrowseSlot())) return appJson({ error: "Too many requests. Try again later." }, 429);
  try {
    const result = await searchAppProducts({
      q: url.searchParams.get("q") ?? "",
      category: url.searchParams.get("category") ?? "",
      open: url.searchParams.get("open") === "1",
    });
    return appJson(result);
  } catch {
    return appJson({ error: "Could not search products." }, 500);
  }
}
