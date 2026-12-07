import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "@/app/api/send-email/route";
import { composeMessage } from "@/lib/contact-submission";
import { MAIL_SECRET_ENV } from "@/lib/mail-service";

/**
 * LAC-9922. The route forwards to mail.lacy.sh and hands the answer back with a status the
 * dialog understands: a 4xx body is shown to the visitor, anything else is replaced.
 */

const post = (body: unknown, headers: Record<string, string> = {}) =>
  POST(
    new NextRequest("https://vibe.rehab/api/send-email", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(body),
    }),
  );

const serviceReplies = (status: number, body: unknown) => {
  const spy = vi.fn(async () => new Response(JSON.stringify(body), { status }));
  vi.stubGlobal("fetch", spy);
  return spy;
};

const enquiry = {
  email: "dana@client.co",
  name: "Dana",
  projectDetails: "My Cursor app falls over on login.",
  website: "",
  submittedValue: "https://github.com/dana/app",
  detectedType: "github",
  type: "roast",
  timeOnPageMs: 9000,
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("POST /api/send-email", () => {
  it("400s without an email and never calls the service (the daily CI probe relies on it)", async () => {
    const spy = serviceReplies(200, { ok: true });
    const res = await post({ name: "healthcheck", type: "roast" });
    expect(res.status).toBe(400);
    expect(spy).not.toHaveBeenCalled();
  });

  it("forwards the visitor's IP, dwell time, honeypot and the composed message", async () => {
    vi.stubEnv(MAIL_SECRET_ENV, "s3cret");
    const spy = serviceReplies(200, { ok: true, id: "em_1" });
    const res = await post(enquiry, { "x-forwarded-for": "198.51.100.7, 10.0.0.1" });
    expect(res.status).toBe(200);
    const sent = JSON.parse((spy.mock.calls[0] as unknown as [string, RequestInit])[1].body as string);
    expect(sent).toMatchObject({
      site: "vibe.rehab",
      secret: "s3cret",
      name: "Dana",
      email: "dana@client.co",
      honeypot: "",
      timeOnPageMs: 9000,
      ip: "198.51.100.7",
    });
    expect(sent.message).toContain("Roast Request");
    expect(sent.message).toContain("https://github.com/dana/app");
    expect(sent.message).toContain("My Cursor app falls over on login.");
  });

  it("fills the service's required name when the visitor left it blank", async () => {
    vi.stubEnv(MAIL_SECRET_ENV, "s3cret");
    const spy = serviceReplies(200, { ok: true });
    await post({ ...enquiry, name: "" });
    const sent = JSON.parse((spy.mock.calls[0] as unknown as [string, RequestInit])[1].body as string);
    expect(sent.name).toBe("Not provided");
  });

  it("a content rejection is a 422 the dialog will show", async () => {
    vi.stubEnv(MAIL_SECRET_ENV, "s3cret");
    serviceReplies(422, { ok: false, error: "Message rejected", reason: "link_spam" });
    const res = await post(enquiry);
    expect(res.status).toBe(422);
    expect((await res.json()).error).toMatch(/links/);
  });

  it("LAC-9707: a provider refusal is a 5xx, never a success", async () => {
    vi.stubEnv(MAIL_SECRET_ENV, "s3cret");
    serviceReplies(502, { ok: false, error: "Resend refused" });
    const res = await post(enquiry);
    expect(res.status).toBe(502);
    expect(JSON.stringify(await res.json())).not.toContain("Resend");
  });
});

describe("composeMessage", () => {
  it("always says what kind of request it is, even with no details", () => {
    expect(composeMessage({ type: "submit" })).toBe("Request Type: Project Help");
  });
  it("labels a submitted URL", () => {
    expect(composeMessage({ type: "submit", submittedValue: "https://x.dev", detectedType: "url" })).toContain(
      "Submitted Website URL:\nhttps://x.dev",
    );
  });
});
