/** Cosmetic identity only. Never change the stable engine seat ID. */
export const AI_IDENTITY = Object.freeze({
  id: "training-bot",
  name: "Cubbo BOT",
  faction: "Haos",
  cardId: "cp-5",
  art: "/assets/cards/sets/cp/full/cp-5.webp",
} as const);

export function isTrainingBot(playerId: string | null | undefined): boolean {
  return playerId === AI_IDENTITY.id;
}

export function aiPlayerName(player: {id:string;name:string}): string {
  return isTrainingBot(player.id) ? AI_IDENTITY.name : player.name;
}

/** Presentation-only compatibility for archived Training event labels. */
export function aiIdentityText(text:string, training:boolean):string {
  return training ? text.replace(/\bMira Nova(?:\s*•\s*Training AI)?\b/g, AI_IDENTITY.name) : text;
}
