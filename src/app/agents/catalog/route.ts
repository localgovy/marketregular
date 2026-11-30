import { agentCatalogResponse, loadAgentCatalogDocument } from "@/lib/agent-catalog-load";

export const dynamic = "force-static";

export async function GET() {
  const doc = await loadAgentCatalogDocument();
  return agentCatalogResponse(doc.index);
}
