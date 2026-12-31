import { menuVendorsForSearch } from "@/lib/data/suggest";

const CACHE = "public, max-age=60, s-maxage=60, stale-while-revalidate=60";

export async function GET(request: Request) {
  const q = (new URL(request.url).searchParams.get("q") ?? "").trim().slice(0, 80);
  try {
    return Response.json(await menuVendorsForSearch(q), {
      headers: { "cache-control": CACHE, "x-robots-tag": "noindex" },
    });
  } catch {
    return Response.json(
      { error: "Search is unavailable." },
      { status: 503, headers: { "cache-control": "no-store" } },
    );
  }
}
