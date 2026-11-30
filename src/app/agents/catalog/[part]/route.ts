import { agentCatalogResponse, loadAgentCatalogDocument } from "@/lib/agent-catalog-load";

export const dynamic = "force-static";
export const dynamicParams = false;

export async function generateStaticParams() {
  const doc = await loadAgentCatalogDocument();
  return doc.parts.map((_, index) => ({ part: String(index + 1) }));
}

export async function GET(_request: Request, context: { params: Promise<{ part: string }> }) {
  const { part } = await context.params;
  const doc = await loadAgentCatalogDocument();
  const body = doc.parts[Number(part) - 1];
  if (!body) {
    return agentCatalogResponse("# MarketRegular catalog\nPublished vendors and the items they sell.\n", 404);
  }
  return agentCatalogResponse(body);
}
