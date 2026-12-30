import { marketProductsResponse } from "@/lib/market-api";

export const dynamic = "force-dynamic";

export async function GET(request: Request, context: { params: Promise<{ slug: string }> }) {
  const { slug } = await context.params;
  return marketProductsResponse(request, slug);
}
