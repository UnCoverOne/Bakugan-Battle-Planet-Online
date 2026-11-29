export type AccountIntentReason =
  | "generic"
  | "achievements"
  | "profile"
  | "records"
  | "collection"
  | "ranked"
  | "social"
  | "publish-deck"
  | "favorite-deck"
  | "protect-progress"
  | "deck-saved"
  | "match-complete";

export type AccountIntent = {
  reason: AccountIntentReason;
  deckId?: string;
  returnTo?: string;
  createdAt: number;
};

const ACCOUNT_INTENT_KEY = "bbp-account-intent-v1";
const MAX_INTENT_AGE_MS = 30 * 60 * 1000;
let inMemoryIntent: AccountIntent | null = null;

export function rememberAccountIntent(
  reason: AccountIntentReason,
  options: Pick<AccountIntent, "deckId" | "returnTo"> = {},
) {
  if (typeof window === "undefined") return;
  const intent: AccountIntent = {
    reason,
    deckId: options.deckId,
    returnTo: options.returnTo,
    createdAt: Date.now(),
  };
  inMemoryIntent = intent;
  try {
    window.sessionStorage.setItem(ACCOUNT_INTENT_KEY, JSON.stringify(intent));
  } catch {
    // Account access remains usable when session storage is unavailable.
  }
}

export function readAccountIntent(): AccountIntent | null {
  if (typeof window === "undefined") return null;
  if (inMemoryIntent && Date.now() - inMemoryIntent.createdAt <= MAX_INTENT_AGE_MS) return inMemoryIntent;
  inMemoryIntent = null;
  try {
    const raw = window.sessionStorage.getItem(ACCOUNT_INTENT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AccountIntent>;
    if (
      typeof parsed.reason !== "string" ||
      typeof parsed.createdAt !== "number" ||
      Date.now() - parsed.createdAt > MAX_INTENT_AGE_MS
    ) {
      window.sessionStorage.removeItem(ACCOUNT_INTENT_KEY);
      return null;
    }
    return parsed as AccountIntent;
  } catch {
    return null;
  }
}

export function clearAccountIntent() {
  if (typeof window === "undefined") return;
  inMemoryIntent = null;
  try {
    window.sessionStorage.removeItem(ACCOUNT_INTENT_KEY);
  } catch {
    // Nothing else is required.
  }
}

export const ACCOUNT_FEATURES = {
  profile: { title: "Profile", copy: "Create an account or log in to access your Brawler profile.", icon: "user-round", href: "/profile" },
  achievements: { title: "Achievements", copy: "Create an account or log in to unlock and track achievements.", icon: "trophy", href: "/profile/achievements" },
  records: { title: "Match Records", copy: "Create an account or log in to access your match records.", icon: "history", href: "/profile/records" },
  collection: { title: "Collection", copy: "Create an account or log in to manage your collection.", icon: "library-big", href: "/collection" },
  ranked: { title: "Ranked", copy: "Create an account or log in to play Ranked.", icon: "trophy", href: "/play?mode=ranked" },
  social: { title: "Connect with Brawlers", copy: "Create an account or log in to connect with other Brawlers.", icon: "users", href: "/" },
} as const;
export type AccountFeature = keyof typeof ACCOUNT_FEATURES;
export function isAccountFeature(value: unknown): value is AccountFeature {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(ACCOUNT_FEATURES, value);
}
export function isAccountRequiredPage(pathname: string) {
  return pathname === "/profile" || pathname.startsWith("/profile/") || pathname === "/collection" || pathname === "/collection/";
}
export function profileAccountFeature(segments: string[]): AccountFeature {
  return segments[0] === "achievements" ? "achievements" : segments[0] === "records" ? "records" : "profile";
}

/** Only known legacy page destinations are recovered; stale action intents are ignored. */
export function legacyAccountDestination(feature: unknown, intent: AccountIntent | null): string {
  const key = isAccountFeature(feature) ? feature : "profile";
  const fallback = ACCOUNT_FEATURES[key].href;
  const candidate = intent?.reason === key ? intent.returnTo : undefined;
  if (!candidate || !candidate.startsWith("/") || candidate.startsWith("//") || /[\\\u0000-\u001f\u007f]/.test(candidate)) return fallback;
  try {
    const target = new URL(candidate,"https://account.invalid");
    const expected = new URL(fallback,"https://account.invalid");
    if (target.origin !== expected.origin) return fallback;
    if (target.pathname !== expected.pathname && !target.pathname.startsWith(expected.pathname+"/")) return fallback;
    return target.pathname+target.search+target.hash;
  } catch { return fallback; }
}

export function accountIntentCopy(reason: AccountIntentReason | undefined) {
  switch (reason) {
    case "profile":
    case "achievements":
    case "records":
    case "collection":
    case "ranked":
    case "social":
      return { eyebrow: "Brawler account", title: ACCOUNT_FEATURES[reason].title, copy: ACCOUNT_FEATURES[reason].copy };
    case "publish-deck":
      return {
        eyebrow: "Publish your strategy",
        title: "Create an account to publish",
        copy: "Your deck is safe on this device. Create an account and it will be published under your Brawler name.",
      };
    case "favorite-deck":
      return {
        eyebrow: "Save a public strategy",
        title: "Create an account to favorite decks",
        copy: "Favorites follow your Brawler account across devices and contribute once to each deck's community total.",
      };
    case "match-complete":
      return {
        eyebrow: "Match complete",
        title: "Protect your battle record",
        copy: "Create an account to keep eligible match records, unlock achievements, and continue on another device.",
      };
    case "deck-saved":
    case "protect-progress":
      return {
        eyebrow: "Protect local progress",
        title: "Keep your decks everywhere",
        copy: "Create an account to back up local decks and settings and use them across devices.",
      };
    default:
      return {
        eyebrow: "Brawler account",
        title: "Create your account",
        copy: "Unlock achievements, publish decks, customise your profile, and protect your progress across devices.",
      };
  }
}
