import {findCombatant} from "../../lib/combatants";
import type {Faction,MatchState,RollOutcome,GameCard} from "../../lib/game";
import {effectiveBakuganFactions} from "../../lib/rules/derived-characteristics";
import {currentRollOutcomes} from "../../lib/rolling";
import type {ZoneOwner} from "./gameScreenState";

export const ROLL_FACTION_COLORS = {
  Pyrus:"pyrus",Aquos:"aquos",Ventus:"ventus",Haos:"haos",Darkus:"darkus",Aurelus:"aurelus",
} as const satisfies Record<Faction,string>;
export function rollFactionColor(faction:Faction|undefined,owner:ZoneOwner){
  return faction&&ROLL_FACTION_COLORS[faction]? `var(--bb-roll-${ROLL_FACTION_COLORS[faction]}-${owner})` : "var(--bb-muted)";
}
export function rollOutcomeLabel(result:RollOutcome["result"]){
  switch(result){
    case "intended-core":return "Hit Target";
    case "overshoot":return "Overshot";
    case "undershoot":return "Undershot";
    case "skew-left":return "Skew Left";
    case "skew-right":return "Skew Right";
    case "path-intercept":return "Intercepted";
    case "open-no-core":return "Opened — No Core";
    case "miss-closed":return "Missed";
  }
}
function publicCard(card:GameCard|undefined):card is GameCard{
  return Boolean(card&&card.catalogId!=="hidden"&&card.name.toLowerCase()!=="hidden card"&&card.art&&!card.art.includes("/card-back.png"));
}
export function rollPresentationViews(match:MatchState,playerId?:string){
  const local=match.players.find(p=>p.id===playerId)??match.players[0];
  return currentRollOutcomes(match).map(outcome=>{
    const player=match.players.find(p=>p.id===outcome.playerId)!;
    const owner:ZoneOwner=player.id===local?.id?"player":"opponent";
    const bakugan=findCombatant(player,outcome.bakuganId);
    const top=bakugan?.evoStack.at(-1)??(bakugan?.fused?bakugan.fusionCharacter:undefined)??bakugan?.character??outcome.combatantCard;
    const card=publicCard(top)?top:undefined;
    const factions=card&&bakugan?effectiveBakuganFactions(bakugan):card?[card.faction]:[];
    const colors=(factions.length?factions:[undefined]).map(f=>rollFactionColor(f,owner));
    const cores=outcome.cores.flatMap(cell=>{
      const placement=match.placements.find(p=>p.cell===cell&&p.attachedTo===outcome.bakuganId);
      return placement?[placement]:[];
    });
    const collision=outcome.collisionDecisions?.find(d=>d.affectedPlayerId===outcome.playerId);
    const contested=collision?.kind==="primary-contested"&&collision.winnerPlayerId!==outcome.playerId;
    const secondaryYielded=collision?.kind==="secondary-yielded";
    return {outcome,owner,card,factions,colors,cores,name:card?.displayName||card?.name||(outcome.deployment==="drop"?"Geogan":"Bakugan"),
      headline:cores.length>=2?"Double Core":(outcome.deployment==="drop"?(outcome.result==="miss-closed"?"Drop Failed":"Drop Successful"):rollOutcomeLabel(outcome.result)),
      secondary:cores.length>=2?rollOutcomeLabel(outcome.result):null,
      contested,secondaryYielded};
  });
}
