import { redactForPlayer, type GameCard, type MatchState } from "../game";
import { deckEnergyFaceVisible } from "../energyVisibility";
import {activeUnchargedEnergyIds} from "../rules/costs";
import { hideRankedDeckLists } from "../ranked-lobby";
import { ENGINE_METADATA_KEY, type EngineBackedMatchState, type GameEvent } from "./types";

export type PublicGameEvent = Pick<GameEvent,
  "gameId" | "commandId" | "sequence" | "type" | "actorId" | "payload" | "engineVersion" | "rulesVersion" | "cardCatalogueVersion" | "digitalAdaptationVersion" | "contentSchemaVersion" | "createdAt"
>;

function hiddenEnergyCard(id: string): GameCard {
  return {
    id,
    catalogId: "hidden",
    number: 0,
    name: "Face-down Energy card",
    displayName: "Face-down Energy card",
    faction: "Aquos",
    factions: [],
    type: "Action",
    cost: 0,
    rarity: "",
    effect: "",
    mechanics: [],
    bPower: null,
    damage: null,
    coreTypes: [],
    evolvesFrom: null,
    art: "/assets/cards/card-missing.svg",
  };
}

export function projectMatchForPlayer(state: MatchState, playerId: string, now = Date.now()): MatchState {
  const projected = hideRankedDeckLists(redactForPlayer(state, playerId), playerId) as EngineBackedMatchState;
  delete projected[ENGINE_METADATA_KEY];
  const owner = projected.players.find((player) => player.id === playerId);
  if (owner) {
    owner.energyZone = owner.energyZone.map((card) => (
      deckEnergyFaceVisible(card, now) ? card : hiddenEnergyCard(card.id)
    ));
  }
  // Preserve public orientation without exposing the opponent’s concealed
  // physical Energy identities. The positional projection is the same one
  // used by the board and movement adapter.
  for(const player of projected.players){
    if(player.id===playerId)continue;
    const source=state.players.find(candidate=>candidate.id===player.id);if(!source)continue;
    const uncharged=new Set(activeUnchargedEnergyIds(source,state.turn));
    player.unchargedEnergyIds=player.energyZone.flatMap((card,index)=>source.energyZone[index]&&uncharged.has(source.energyZone[index].id)?[card.id]:[]);
    if(player.tappedEnergyIds)player.tappedEnergyIds=[...player.unchargedEnergyIds];
    if(player.energyRechargeLocks)player.energyRechargeLocks=Object.fromEntries(player.energyZone.flatMap((card,index)=>{const original=source.energyZone[index],lock=original?source.energyRechargeLocks?.[original.id]:undefined;return lock===undefined?[]:[[card.id,lock]];}));
  }
  return projected;
}

function clientEventPayload(event: GameEvent) {
  if (event.type === "CARD_MOVED" && event.payload.to === "energy") {
    const safe = { ...event.payload };
    Reflect.deleteProperty(safe, "cardName");
    Reflect.deleteProperty(safe, "cardType");
    return { ...safe, cardName: "Face-down Energy card" };
  }
  return event.payload;
}

function publicShape(event: GameEvent): PublicGameEvent {
  return {
    gameId: event.gameId,
    commandId: event.commandId,
    sequence: event.sequence,
    type: event.type,
    actorId: event.actorId,
    payload: clientEventPayload(event),
    engineVersion: event.engineVersion,
    rulesVersion: event.rulesVersion,
    cardCatalogueVersion: event.cardCatalogueVersion,
    digitalAdaptationVersion: event.digitalAdaptationVersion,
    contentSchemaVersion: event.contentSchemaVersion,
    createdAt: event.createdAt,
  };
}

export type ProjectedEventStreams = { publicEvents: PublicGameEvent[]; privateEvents: PublicGameEvent[] };
export function projectEventStreamsForPlayer(events: readonly GameEvent[], playerId: string): ProjectedEventStreams {
  return {
    publicEvents: events.filter((event) => event.visibility === "public").map(publicShape),
    privateEvents: events.filter((event) => event.visibility === "controller" && event.visibleTo === playerId).map(publicShape),
  };
}

export function projectEventsForPlayer(events: readonly GameEvent[], playerId: string): PublicGameEvent[] {
  const streams = projectEventStreamsForPlayer(events, playerId);
  return [...streams.publicEvents, ...streams.privateEvents].sort((left, right) => left.sequence - right.sequence);
}
