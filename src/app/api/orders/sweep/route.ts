import { NextResponse } from "next/server";
import { sweepOrderDeadlines } from "@/lib/stall-payments";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return NextResponse.json({ error: "Not configured." }, { status: 500 });
  const header = request.headers.get("authorization");
  if (header !== `Bearer ${secret}`) return NextResponse.json({ error: "Not allowed." }, { status: 401 });
  await sweepOrderDeadlines();
  return NextResponse.json({ ok: true });
}
