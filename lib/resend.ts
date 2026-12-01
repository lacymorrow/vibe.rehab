import { Resend } from "resend";
import { applyRealEmailGuard, shouldBlockRealEmail } from "@/lib/resend-guard";

/**
 * The only place this app builds a Resend client. Returns null when
 * `RESEND_API_KEY` is unset so each route keeps its own missing-key handling.
 *
 * Outside production (local dev, tests, Vercel preview) the client refuses
 * every write and logs the payload instead. See resend-guard.ts.
 */
export function getResend(): Resend | null {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) return null;

  const client = new Resend(apiKey);
  const blocked = shouldBlockRealEmail({
    nodeEnv: process.env.NODE_ENV,
    vercelEnv: process.env.VERCEL_ENV,
    allowRealEmail: process.env.ALLOW_REAL_EMAIL_IN_DEV,
  });

  return blocked ? applyRealEmailGuard(client) : client;
}
