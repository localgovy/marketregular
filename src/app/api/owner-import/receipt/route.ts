import { readImportReceipt } from "@/lib/imports/server/commit";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export function POST(request: Request) {
  return readImportReceipt(request);
}
