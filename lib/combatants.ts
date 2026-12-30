import type { Bakugan, GameCard, MatchState, PlayerState, TemporaryCombatant } from "./game";

/** Permanent team membership and battlefield participation are deliberately distinct. */
export function combatants(player: Pick<PlayerState, "bakugan" | "temporaryCombatant">): Bakugan[] {
  return player.temporaryCombatant ? [...player.bakugan, player.temporaryCombatant] : player.bakugan;
}
export function combatantsOrEmpty(player?: PlayerState): Bakugan[] { return player ? combatants(player) : []; }
export function findCombatant(player: PlayerState, id?: string): Bakugan | undefined {
  return id ? combatants(player).find(member => member.id === id) : undefined;
}
export function activeCombatant(state: MatchState, playerId: string): Bakugan | undefined {
  const player = state.players.find(member => member.id === playerId);
  return player && findCombatant(player, state.selected[playerId]);
}
export const DEFAULT_DROP_ACCURACY = 95;
export const DEFAULT_DROP_DOUBLE_CORE_CHANCE = 5;
export function deploymentProbability(value: number | undefined, fallback: number): number {
  return Number.isFinite(value) ? Math.min(100, Math.max(0, Math.round(value!))) : fallback;
}
export function createTemporaryCombatant(card: GameCard, cardOwnerId: string, replacedBakuganId: string): TemporaryCombatant {
  if (card.type !== "Geogan") throw new Error("Expected a Geogan card.");
  return {
    id: "temporary:" + card.id, character: card, name: card.displayName || card.name, faction: card.faction,
    bPower: card.bPower ?? 0, damage: card.damage ?? 0, art: card.art, open: false, heldCoreCells: [], evoStack: [], bakuGear: [],
    rollAccuracy: deploymentProbability(card.dropAccuracy, DEFAULT_DROP_ACCURACY),
    doubleCoreChance: deploymentProbability(card.doubleCoreChance, DEFAULT_DROP_DOUBLE_CORE_CHANCE),
    cardOwnerId, replacedBakuganId,
  };
}
