import { NextResponse } from "next/server";
import { db } from "@/lib/supabase";
import { opustackSubmitOtp } from "@/lib/gateways";

/**
 * The SMS code step of an OpusTack deposit.
 *
 * A number OpusTack has not charged before is sent a code before any prompt.
 * The player types it on the deposit screen and it is passed on from here.
 * Nothing is credited on this path: a good code only makes OpusTack send the
 * approval prompt, and the deposit is settled the usual way after that.
 */
export async function POST(req: Request) {
  const supabase = db();
  if (!supabase) return NextResponse.json({ error: "Service unavailable" }, { status: 503 });

  let body: { userId?: string; reference?: string; otp?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  const otp = String(body.otp ?? "").replace(/\D/g, "");
  if (!body.userId) return NextResponse.json({ error: "Sign in first" }, { status: 401 });
  if (!body.reference) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  if (otp.length < 4 || otp.length > 8) {
    return NextResponse.json({ error: "Enter the code from the SMS" }, { status: 400 });
  }

  const { data: payment } = await supabase
    .from("payments")
    .select("reference, user_id, provider, status")
    .eq("reference", body.reference)
    .maybeSingle();

  // One answer for a missing deposit and for somebody else's.
  if (!payment || payment.user_id !== body.userId || payment.provider !== "opustack") {
    return NextResponse.json({ error: "Deposit not found" }, { status: 404 });
  }
  if (payment.status !== "pending") {
    return NextResponse.json({ error: "This deposit is no longer waiting for a code" }, { status: 409 });
  }

  const result = await opustackSubmitOtp(payment.reference, otp);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 502 });

  return NextResponse.json({ ok: true });
}
