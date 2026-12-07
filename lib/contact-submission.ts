/** What the contact dialog posts, turned into what the mail service takes (LAC-9922). */

/** The dialog's hidden field (LAC-6012). A value means a bot; the service fakes a success. */
export const HONEYPOT_FIELD = "website";

const SUBMITTED_LABEL: Record<string, string> = {
  github: "GitHub Repository",
  url: "Website URL",
  email: "Email",
};

export const str = (value: unknown): string => (typeof value === "string" ? value.trim() : "");

export const clientIp = (headers: Headers): string =>
  headers.get("x-forwarded-for")?.split(",")[0]?.trim() || headers.get("x-real-ip") || "unknown";

/**
 * The service takes one free-text message. This form collects up to three things (the kind of
 * request, the repo or URL typed on the landing page, and optional details), so they are written
 * into the body in the order a person reading the mail wants them.
 */
export const composeMessage = (body: Record<string, unknown>): string => {
  const lines = [`Request Type: ${body.type === "roast" ? "Roast Request" : "Project Help"}`];
  const submitted = str(body.submittedValue);
  if (submitted) {
    const label = SUBMITTED_LABEL[str(body.detectedType)] ?? "Message";
    lines.push("", `Submitted ${label}:`, submitted);
  }
  const details = str(body.projectDetails);
  if (details) lines.push("", "Project Details:", details);
  return lines.join("\n");
};
