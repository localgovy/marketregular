import { appJson, appOptions } from "@/lib/app-cors";
import { listAppMarkets } from "@/lib/app-catalog";
import { takeBrowseSlot } from "@/lib/mail-limit";

export const dynamic = "force-dynamic";

function numberOrNull(value: string | null) {
  if (!value) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function OPTIONS() {
  return appOptions();
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const weekday = numberOrNull(url.searchParams.get("weekday"));
  const lat = numberOrNull(url.searchParams.get("lat"));
  const lng = numberOrNull(url.searchParams.get("lng"));
  if (!(await takeBrowseSlot())) return appJson({ error: "Too many requests. Try again later." }, 429);
  try {
    const markets = await listAppMarkets({
      q: url.searchParams.get("q") ?? "",
      weekday: weekday != null && weekday >= 0 && weekday <= 6 ? weekday : null,
      open: url.searchParams.get("open") === "1",
      lat,
      lng,
      limit: numberOrNull(url.searchParams.get("limit")) ?? 60,
    });
    return appJson({ markets });
  } catch {
    return appJson({ error: "Could not load markets." }, 500);
  }
}
