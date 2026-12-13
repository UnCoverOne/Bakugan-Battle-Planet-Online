/**
 * Patch history is maintained newest first. Add verified releases here as they
 * are published; do not manufacture earlier version entries or release dates.
 */
export type WebsitePatch = {
  version: string;
  title: string;
  summary: string;
  status: string;
  publishedAt: string | null;
  sections: readonly { title: string; items: readonly string[] }[];
};

export const WEBSITE_PATCHES: readonly WebsitePatch[] = [
  {
    version: "1.0.1",
    title: "Smoother browsing and battles",
    summary: "Cards keep their place while artwork loads. Follow changes to priority, B-Power and damage more easily during a match.",
    status: "Published",
    publishedAt: "2026-12-13",
    sections: [
      {
        title: "Browsing and loading",
        items: [
          "Compendium, Collection and Deck Builder tiles appear in reading order. Placeholders reserve space for artwork that is still loading.",
          "Deck galleries, achievements, match records and standings now use the same reveal pattern.",
          "Menus and panels open more smoothly. Reduced Motion keeps loading placeholders static and skips list animations.",
        ],
      },
      {
        title: "Gameplay",
        items: [
          "Hand cards shift into place as you draw and play. Fusion, BakuCore transfers and deck shuffles have new animations.",
          "Priority changes, counters and Brawl Preview updates are easier to spot. Rolls and phase announcements resolve more quickly on screen.",
        ],
      },
      {
        title: "Account access",
        items: ["Password resets now use a code sent to your account email."],
      },
    ],
  },
  {
    version: "1.0.0",
    title: "Battle Planet Online redesigned",
    summary: "Jump back into a match from Home, build decks on your phone and follow every roll, target and Flip on the redesigned battlefield.",
    status: "Published",
    publishedAt: "2026-12-13",
    sections: [
      {
        title: "Home and navigation",
        items: [
          "Start or resume a match from Home. Check your achievements, featured deck and recent battles below the banner.",
          "Home, Play, Decks and Compendium stay within reach in the bottom bar on mobile.",
        ],
      },
      {
        title: "Decks and Compendium",
        items: [
          "Browse cards in compact or regular view. Compare Roll Accuracy and Double Core Chance on Character Cards.",
          "Switch printings without losing your copy count, preview your deck before saving and share it with a shorter code.",
        ],
      },
      {
        title: "Play and matchmaking",
        items: [
          "Return to an open lobby and mark yourself ready when your deck is set. Ranked lets you bring three decks and keeps opposing deck lists hidden.",
        ],
      },
      {
        title: "On the battlefield",
        items: [
          "Drag cards onto the field to play them or into Energy to energize them. The phase tracker and highlighted targets guide your next move.",
          "Follow faction-coloured roll trails, compare B-Power in the Brawl Preview and watch remaining damage update as armour and Flips resolve.",
          "Inspect pending effects in the Batch or review the Event Log to see which cards they targeted. Chat stays open while you play.",
          "The starting coin toss, BakuCore placement, tie breakers and alternate wins each have their own presentation.",
        ],
      },
      {
        title: "Your profile and results",
        items: [
          "Personalise your profile banner, manage friend requests and messages, and review achievements, match records and leaderboard standings.",
          "Stay on the field after a game to review the last turn. Full results appear at the end of the series.",
        ],
      },
    ],
  },
  {
    version: "0.4.0",
    title: "Homepage improvements",
    summary: "A redesigned homepage with player progression, community decks and battle activity.",
    status: "Development update",
    publishedAt: null,
    sections: [
      {
        title: "Improvements",
        items: [
          "Redesigned the homepage hero and improved its responsive layout.",
          "Added the Achievements and Featured Deck homepage panels.",
          "Refreshed achievement category icons and completion progress colours.",
        ],
      },
      {
        title: "New Features",
        items: [
          "Introduced Battle Activity with lifetime statistics and the latest match.",
          "Added a compact website version and updates section.",
        ],
      },
    ],
  },
];

export const WEBSITE_UPDATE = WEBSITE_PATCHES[0];

export function websitePatchHref(patch: Pick<WebsitePatch, "version">) {
  return `/updates/${encodeURIComponent(patch.version)}`;
}

export function findWebsitePatch(version: string): WebsitePatch | undefined {
  return WEBSITE_PATCHES.find((patch) => patch.version === version);
}
