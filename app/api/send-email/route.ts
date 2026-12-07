import { type NextRequest, NextResponse } from "next/server";
import {
  clientIp,
  composeMessage,
  HONEYPOT_FIELD,
  str,
} from "@/lib/contact-submission";
import { GENERIC_FAILURE, sendViaMailService } from "@/lib/mail-service";

const SUCCESS_MESSAGE = "Your message has been received. We'll get back to you soon!";

/**
 * Contact form submission (LAC-9922).
 *
 * Sending, the honeypot, the content rules, the per-visitor rate limit and the test sentinel all
 * live in the shared mail service (mail.lacy.sh). This route forwards what only this server can
 * know (the visitor's IP, the dwell time the dialog measured and the hidden field) and passes the
 * answer back. It does not interpret the verdict: a honeypot trip comes back as a plain success
 * because the service lies to bots on purpose.
 */
export async function POST(request: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = ((await request.json()) ?? {}) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Email is required" }, { status: 400 });
  }

  const email = str(body.email);
  if (!email) {
    return NextResponse.json({ error: "Email is required" }, { status: 400 });
  }

  const rawDwell = Number(body.timeOnPageMs);
  const result = await sendViaMailService({
    // Name is optional on this form and required by the service.
    name: str(body.name) || "Not provided",
    email,
    message: composeMessage(body),
    honeypot: str(body[HONEYPOT_FIELD]),
    timeOnPageMs: Number.isFinite(rawDwell) ? rawDwell : 0,
    ip: clientIp(request.headers),
  });

  if (!result.ok) {
    return NextResponse.json(
      { error: result.error ?? GENERIC_FAILURE },
      { status: result.status },
    );
  }
  return NextResponse.json({ success: true, message: SUCCESS_MESSAGE });
}
