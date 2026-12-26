import { ServiceUnavailableError } from "./server-errors";

export type EmailPurpose = "password-reset" | "verify-email" | "change-email";
const encoder = new TextEncoder();
const CODE_MODULUS = 1_000_000;
const RANDOM_LIMIT = Math.floor(0x100000000 / CODE_MODULUS) * CODE_MODULUS;

export function generateEmailCode(): string {
  const values = new Uint32Array(1);
  do { crypto.getRandomValues(values); } while (values[0] >= RANDOM_LIMIT);
  return String(values[0] % CODE_MODULUS).padStart(6, "0");
}

export function validEmailCode(value: unknown): value is string {
  return typeof value === "string" && /^[0-9]{6}$/.test(value);
}

export async function emailCodeHash(code: string, userId: string, purpose: EmailPurpose, targetEmail: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const payload = JSON.stringify(["battleplanet-email-code-v1", userId, purpose, targetEmail, code]);
  const result = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(payload)));
  return Array.from(result, value => value.toString(16).padStart(2, "0")).join("");
}

export async function emailCodeSecret(): Promise<string> {
  const { env } = await import("cloudflare:workers");
  // Use a dedicated secret if one is configured. The existing Resend secret is
  // a strong, server-only fallback until EMAIL_CODE_SECRET is provisioned.
  const secrets = env as typeof env & { EMAIL_CODE_SECRET?: string; RESEND_API_KEY?: string };
  const secret = secrets.EMAIL_CODE_SECRET || secrets.RESEND_API_KEY;
  if (!secret) throw new ServiceUnavailableError("Email verification is temporarily unavailable.", "Missing EMAIL_CODE_SECRET / RESEND_API_KEY.");
  return secret;
}

function escapeHtml(text: string): string {
  const escapes: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  return text.replace(/[&<>"']/g, character => escapes[character] ?? character);
}

export async function sendAccountCode(destination: string, code: string, purpose: EmailPurpose): Promise<void> {
  const { env } = await import("cloudflare:workers");
  const config = env as typeof env & { RESEND_API_KEY?: string; EMAIL_FROM?: string; EMAIL_REPLY_TO?: string; APP_URL?: string };
  if (!config.RESEND_API_KEY) throw new ServiceUnavailableError("Email is temporarily unavailable.", "Missing RESEND_API_KEY.");
  const title = purpose === "password-reset" ? "Reset your BattlePlanet password"
    : purpose === "change-email" ? "Confirm your new BattlePlanet email" : "Verify your BattlePlanet email";
  const explanation = purpose === "password-reset"
    ? "Someone requested a password reset for your BattlePlanet account."
    : purpose === "change-email" ? "Confirm this email address to update your BattlePlanet account."
    : "Verify this email address to secure your BattlePlanet account.";
  const link = "https://battleplanet.eu";
  const text = `${explanation}\n\nYour one-time code is: ${code}\n\nIt expires in 10 minutes. If you did not request this, you can ignore this message.\n\n${link}`;
  const html = `<!doctype html><html><body style="margin:0;padding:32px 16px;background:#111720;color:#f6f7fa;font-family:Arial,sans-serif"><main style="max-width:520px;margin:auto;background:#202936;border:1px solid #3b4658;border-radius:16px;padding:32px"><img src="${link}/assets/branding/logo.png" alt="BattlePlanet" width="70" height="70" style="object-fit:contain"><h1 style="font-size:24px;color:#fff">${escapeHtml(title)}</h1><p style="line-height:1.6">${escapeHtml(explanation)}</p><p style="font-size:13px;color:#b8c2d0">YOUR VERIFICATION CODE</p><p style="font-size:36px;font-weight:bold;letter-spacing:8px;color:#fff">${code}</p><p style="line-height:1.6">This code expires in <strong>10 minutes</strong> and can only be used once. If you did not request this, ignore this email.</p><hr style="border:0;border-top:1px solid #3b4658"><p style="font-size:12px;color:#b8c2d0">BattlePlanet · ${link}</p></main></body></html>`;
  let response: Response;
  try {
    response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { authorization: `Bearer ${config.RESEND_API_KEY}`, "content-type": "application/json" },
      body: JSON.stringify({
        from: config.EMAIL_FROM || "BattlePlanet <no-reply@battleplanet.eu>",
        to: [destination],
        reply_to: config.EMAIL_REPLY_TO || "support@battleplanet.eu",
        subject: title, text, html,
      }),
    });
  } catch {
    throw new ServiceUnavailableError("Email could not be sent. Please try again.", "Resend request failed.");
  }
  if (!response.ok) {
    console.error("Resend email delivery rejected", { status: response.status });
    throw new ServiceUnavailableError("Email could not be sent. Please try again.", `Resend returned HTTP ${response.status}.`);
  }
}
