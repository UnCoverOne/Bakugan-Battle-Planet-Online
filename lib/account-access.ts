import type { GuestDataSummary } from "./guest-data";

export function normalizeBrawlerName(value: string) {
  return value.trim().replace(/\s+/g, " ");
}
export function brawlerNameError(value: string) {
  const name = normalizeBrawlerName(value);
  if (!name || name.length > 20) return "Brawler name must be between 1 and 20 characters.";
  if (!/^[\p{L}\p{N} _'-]+$/u.test(name)) return "Use letters, numbers, spaces, apostrophes, underscores or hyphens.";
  if (/^(admin|administrator|moderator|official|support)$/i.test(name)) return "That reserved Brawler name cannot be used.";
  return "";
}
export function validAccountEmail(value: string) {
  const email = value.trim();
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}
export function newPasswordError(value: string, confirmation: string) {
  if (value.length < 10 || value.length > 128) return "Use a password between 10 and 128 characters.";
  if (value !== confirmation) return "Passwords do not match.";
  return "";
}
/** Do not advertise active matches as transferable account progress. */
export function transferableGuestLabels(summary: GuestDataSummary) {
  return summary.labels.filter(label => label !== "1 active match");
}
export function safeAccountReturn(value: string | undefined, fallback: string) {
  const valid = (path: string) => path.startsWith("/") && !path.startsWith("//") && !/[\\\u0000-\u001f\u007f]/.test(path);
  return value && valid(value) ? value : valid(fallback) ? fallback : "/";
}
