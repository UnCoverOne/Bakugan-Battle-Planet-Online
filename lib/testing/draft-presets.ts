import { BAKUGAN, CARD_BY_ID } from "../data";
import { revealedFlipCanBePlayed, type Bakugan, type GameCard, type MatchState } from "../game";
import type { RuleDefinition } from "../rules/model";
import type { TestDraft } from "./draft-input";
import { changeScenarioPhase, moveScenarioCard, scenarioFromOpening } from "./scenario-model";
import type { ScenarioBakugan, ScenarioConfig } from "./scenario";

export function draftCharacter(id: string, cards: ReadonlyMap<string, GameCard>): Bakugan | undefined {
  const original = BAKUGAN.find(b => b.character.catalogId === id);
  const front=cards.get(id);
  const paired=original?.character.fusionPairId?[...cards.values()].find(c=>c.fusionFace==="b"&&c.fusionPairId===original.character.fusionPairId):undefined;
  if(!front&&!paired)return original;
  const card = front ?? original?.character;
  if (!card) return undefined;
  if (card.type !== "Character" || card.fusionFace === "b" || card.bPower === null || card.damage === null) return undefined;
  const fusionCharacter = card.fusionPairId
    ? paired ?? [...cards.values()].find(c => c.fusionPairId === card.fusionPairId && c.fusionFace === "b") ?? (original?.fusionCharacter?.fusionPairId===card.fusionPairId?original?.fusionCharacter:undefined)
    : undefined;
  return {
    ...original, id, name: card.displayName, faction: card.faction, bPower: card.bPower, damage: card.damage, art: card.art,
    rollAccuracy: original?.rollAccuracy ?? 90, doubleCoreChance: original?.doubleCoreChance ?? 5,
    character: card, fusionCharacter, open: false, heldCoreCells: [], evoStack: [], bakuGear: [],
  };
}

function slot(bakugan: Bakugan, draft?: TestDraft): ScenarioBakugan {
  return {
    character: bakugan.character.catalogId, open: false, evo: [], gear: [], power: 0, damage: 0, frost: 0,
    doubleStrike: false, shadowStrike: false, accuracy: draft?.rolling?.accuracy ?? bakugan.rollAccuracy,
    doubleCore: draft?.rolling?.doubleCore ?? bakugan.doubleCoreChance,
  };
}

export function draftPreset(
  match: MatchState,
  drafts: readonly TestDraft[],
  focusId: string,
  cards: ReadonlyMap<string, GameCard>,
  definitions: ReadonlyMap<string, RuleDefinition>,
  activeHero = false,
): { scenario: ScenarioConfig; damage: boolean; fused: Set<string> } {
  const focus = cards.get(focusId);
  if (!focus) throw Error("Choose a draft printing for the preset.");
  const damage = !activeHero && (focus.type === "Flip" || focus.type === "Flip Hero");
  const config = changeScenarioPhase(scenarioFromOpening(match, (focus.displayName + " draft").slice(0, 80)), focus.type === "Character" && focus.fusionFace !== "b" ? "selection" : "power");
  config.starting = "A";
  config.priority = "A";
  config.turn = 2;
  const required = new Map<string, ScenarioBakugan>();
  const fused = new Set<string>();
  function addCharacter(id: string, draft?: TestDraft) {
    const bakugan = draftCharacter(id, cards);
    if (!bakugan) throw Error("The preset requires a playable Character for " + id + ".");
    if (!required.has(id) || draft?.rolling) required.set(id, slot(bakugan, draft));
    return bakugan;
  }
  const ordered = [...drafts].sort((a,b) => Number(b.card.id === focusId) - Number(a.card.id === focusId));
  for (const draft of ordered) {
    const card = cards.get(draft.card.id)!;
    if (card.type === "Character" && card.fusionFace !== "b") addCharacter(card.catalogId, draft);
    if (card.type === "Character" && card.fusionFace === "b") {
      const front = [...cards.values(), ...CARD_BY_ID.values()].find(c => c.type === "Character" && c.fusionPairId === card.fusionPairId && c.fusionFace === "a");
      if (!front) throw Error("The Fusion draft requires its front Character printing.");
      addCharacter(front.catalogId, draft);
      fused.add(front.catalogId);
    }
    if (card.type === "Evo") {
      const targets = definitions.get(card.catalogId)?.play.evolvesFrom ?? [];
      const target = targets.map(id => cards.get(id) ?? CARD_BY_ID.get(id)).find(Boolean);
      if (!target) throw Error(card.displayName + " requires an authored Evo target.");
      if (target.fusionFace === "b") {
        const front = [...cards.values(), ...CARD_BY_ID.values()].find(c => c.type === "Character" && c.fusionPairId === target.fusionPairId && c.fusionFace === "a");
        if (!front) throw Error("The Evo requires its front Fusion Character.");
        addCharacter(front.catalogId);
        fused.add(front.catalogId);
      } else addCharacter(target.catalogId);
    }
  }
  if (required.size > 3) throw Error("These drafts require more than three compatible Bakugan. Choose fewer Character or Evo drafts.");
  const a = config.players.A;
  a.bakugan = [...required.values(), ...a.bakugan.filter(b => !required.has(b.character))].slice(0,3);
  if (config.phase === "power") {
    a.selected = 0;
    a.bakugan[0].open = true;
  }
  const flips = ordered.filter(draft => ["Flip", "Flip Hero"].includes(draft.card.type));
  const plays = ordered.filter(draft => !["Character", "Flip", "Flip Hero"].includes(draft.card.type));
  plays.forEach((draft,i) => { a.zones.hand[i] = draft.card.id; });
  flips.forEach((draft,i) => { a.zones.deck[i] = draft.card.id; });
  if (activeHero) {
    const source = focus.type === "Flip Hero" ? "deck" : "hand";
    config.players.A = moveScenarioCard(a, source, a.zones[source].indexOf(focusId), "heroes");
  }
  if (damage) {
    const opponent = match.players[1], owner = match.players[0];
    const canStop = (attacker: Bakugan) => revealedFlipCanBePlayed({
      ...match, phase: "damage", pendingLoser: owner.id, revealedFlip: focus,
      players: [owner, { ...opponent, bakugan: [attacker] }],
      damageOrigin: attacker.id, damageFaction: attacker.faction,
    }, owner.id, focus);
    const attacker = [...opponent.bakugan, ...BAKUGAN].find(candidate => canStop(draftCharacter(candidate.character.catalogId,cards) ?? candidate));
    if (attacker) {
      const lineup = config.players.B.bakugan;
      const position = lineup.findIndex(b => b.character === attacker.character.catalogId);
      config.players.B.selected = Math.max(0, position);
      if (position === -1) lineup[0] = slot(attacker);
      lineup[config.players.B.selected].open = true;
    }
  }
  for (const seat of ["A","B"] as const) {
    let player = config.players[seat];
    for (let i=0;i<Math.min(10,player.zones.deck.length-flips.length);i++) {
      player = moveScenarioCard(player,"deck",player.zones.deck.length-1,"energy");
    }
    config.players[seat] = player;
  }
  return { scenario: config, damage, fused };
}

/** A fused face is a selectable printing, but its physical team slot is
 * always built from the corresponding front and the resolved back. */
export function testCharacterSelection(id:string,cards:ReadonlyMap<string,GameCard>){
  const selected=cards.get(id)??CARD_BY_ID.get(id);
  if(!selected||selected.type!=="Character")return undefined;
  const fused=selected.fusionFace==="b";
  const front=fused?[...cards.values(),...CARD_BY_ID.values()].find(card=>card.fusionFace==="a"&&card.fusionPairId===selected.fusionPairId):selected;
  if(!front)return undefined;
  const character=draftCharacter(front.catalogId,cards);
  if(!character||fused&&!character.fusionCharacter)return undefined;
  return {character,fused};
}
