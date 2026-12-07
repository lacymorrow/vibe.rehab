import type { Resend } from "resend";

/**
 * Keeps a non-production process from reaching real inboxes with a real key.
 *
 * A local `.env` can carry a working `RESEND_API_KEY` for a Resend-verified
 * sending domain. Nothing in the app distinguished that from production, so any
 * form submitted against `bun dev` sent real mail from the real domain to
 * whatever address was in the field, and wrote real contacts into the live
 * audience. Two people were promised "50% off forever" that way, from a laptop
 * (LAC-9216 / LAC-9223).
 *
 * Outside production nothing leaves the process unless
 * `ALLOW_REAL_EMAIL_IN_DEV` is set to `true`.
 *
 * "Outside production" is two conditions, not one. A Vercel preview build sets
 * `NODE_ENV=production`, so keying on `NODE_ENV` alone left every preview
 * deployment sending real mail and writing real contacts from an unreviewed
 * branch. `VERCEL_ENV=preview` is the second trigger (LAC-9271).
 *
 * The patch goes on the client's HTTP verbs rather than on `emails.send`,
 * because every namespace in the SDK (emails, batch, broadcasts, contacts,
 * segments, domains, apiKeys) issues its writes through
 * `this.resend.post|put|patch|delete`. One patch therefore covers every write
 * through this client, including the namespaces this app does not use yet.
 * Reads (`get`) stay live, so listing domains or fetching a sent email still
 * works in dev.
 *
 * Every send in this app goes through `getResend()` in `resend.ts`, and a test
 * fails if a route constructs its own client. The contact form no longer uses
 * Resend at all; it sends through mail.lacy.sh (LAC-9922). Anything that takes `RESEND_API_KEY` and
 * writes over HTTP directly would bypass this and need its own guard.
 */

/** HTTP verbs every mutating SDK call routes through. */
const WRITE_METHODS = ["post", "put", "patch", "delete"] as const;

/** Stand-in id returned to callers in place of a real Resend resource id. */
export const BLOCKED_RESULT_ID = "resend-blocked-outside-production";

export interface RealEmailGuardEnv {
  /** `process.env.NODE_ENV`. */
  nodeEnv: string | undefined;
  /**
   * `process.env.VERCEL_ENV`: `"production"`, `"preview"` or `"development"`
   * on Vercel, and unset everywhere else.
   *
   * Required rather than optional on purpose. A forgotten key is this
   * defect's own shape - a transport that quietly stops being guarded - and a
   * required field turns that into a typecheck error instead.
   */
  vercelEnv: string | undefined;
  /** `process.env.ALLOW_REAL_EMAIL_IN_DEV`. */
  allowRealEmail: string | undefined;
}

/** Lowercased and trimmed, so a stray space or case cannot slip past a match. */
const normalize = (value: string | undefined): string | undefined => value?.trim().toLowerCase();

/**
 * True when this process must not write to Resend.
 *
 * Two reasons to refuse, and the override clears both:
 *
 * 1. `NODE_ENV` is not `production`: `development`, `test`, or unset.
 * 2. `VERCEL_ENV` is `preview`. A Vercel preview build sets
 *    `NODE_ENV=production`, so reason 1 alone let every preview deployment
 *    send real mail and write real contacts, from a branch nobody reviewed.
 *
 * Reason 2 keys on the positive value only. An unset `VERCEL_ENV` - a
 * self-hoster, a Docker image, a CI job - keeps whatever `NODE_ENV` says, so
 * this adds no new refusal off Vercel. `VERCEL_ENV=development` (`vercel dev`)
 * needs no arm of its own: it sets `NODE_ENV=development`, which reason 1
 * already catches.
 *
 * Doing nothing is the safe answer in every case.
 */
export const shouldBlockRealEmail = ({
  nodeEnv,
  vercelEnv,
  allowRealEmail,
}: RealEmailGuardEnv): boolean => {
  if (normalize(allowRealEmail) === "true") {
    return false;
  }

  if (normalize(vercelEnv) === "preview") {
    return true;
  }

  return nodeEnv !== "production";
};

/**
 * Why a write was refused, for the log line.
 *
 * Its own function because the reason is not always `NODE_ENV`: on a Vercel preview `NODE_ENV` reads `production`,
 * so naming it there would send a reader to a variable that looks correct.
 */
export const realEmailBlockReason = ({
  nodeEnv,
  vercelEnv,
}: Omit<RealEmailGuardEnv, "allowRealEmail">): string =>
  normalize(vercelEnv) === "preview"
    ? 'VERCEL_ENV is "preview", so this is a Vercel preview deployment'
    : `NODE_ENV is "${nodeEnv ?? "unset"}", not "production"`;

/** The reason read from the live process, which is what every log site wants. */
export const realEmailBlockReasonFromProcess = (): string =>
  realEmailBlockReason({
    nodeEnv: process.env.NODE_ENV,
    vercelEnv: process.env.VERCEL_ENV,
  });

/**
 * Replaces the client's write verbs with loggers. Mutates and returns the same
 * client, because the SDK's namespaces each hold a reference to this exact
 * object and call its methods through that reference; a wrapper or a Proxy
 * around it would be bypassed.
 */
export const applyRealEmailGuard = <T extends Resend>(client: T): T => {
  for (const method of WRITE_METHODS) {
    Object.defineProperty(client, method, {
      configurable: true,
      enumerable: false,
      writable: true,
      value: (path: string, entity?: unknown) => {
        console.warn(
          `[resend] Blocked ${method.toUpperCase()} ${path}: ` +
            `${realEmailBlockReasonFromProcess()}. ` +
            "Set ALLOW_REAL_EMAIL_IN_DEV=true to send for real. Payload:",
          entity ?? null
        );

        // Success-shaped so a dev form behaves as if the mail went out. The
        // callers that read `result.data.id` get the sentinel above.
        // Not an `async` arrow: there is nothing to await, and
        // @typescript-eslint/require-await rejects one that never does.
        return Promise.resolve({ data: { id: BLOCKED_RESULT_ID }, error: null });
      },
    });
  }

  return client;
};
