import { NextResponse } from "next/server";
import { sendStripeKeyAlert } from "@/lib/ops-mail";
import { sweepOrderDeadlines } from "@/lib/stall-payments";
import { stripeKeyProblem } from "@/lib/stripe";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return NextResponse.json({ error: "Not configured." }, { status: 500 });
  const header = request.headers.get("authorization");
  if (header !== `Bearer ${secret}`) return NextResponse.json({ error: "Not allowed." }, { status: 401 });
  const keyProblem = await stripeKeyProblem();
  if (keyProblem) {
    console.error("stripe key", keyProblem);
    await sendStripeKeyAlert(keyProblem);
  }
  try {
    await sweepOrderDeadlines();
  } catch (error) {
    console.error("order deadline sweep", error instanceof Error ? error.message : "failed");
    return NextResponse.json({ error: "Could not sweep orders." }, { status: 500 });
  }
  if (keyProblem) return NextResponse.json({ error: "Stripe key problem." }, { status: 503 });
  return NextResponse.json({ ok: true });
}
