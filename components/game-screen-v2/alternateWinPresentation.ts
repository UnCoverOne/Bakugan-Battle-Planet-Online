import type { GameCard, MatchState, PlayerState } from "../../lib/game";
import type {TimedCue} from "../application/audio/soundLibrary";

export const DRAGONOID_MAXIMUS_CARD_ID = "ex-2";
export const DRAGONOID_MAXIMUS_HERO_CARD_IDS = ["bb-207", "bb-215", "bb-202"] as const;
export function isDragonoidMaximusResult(match: MatchState | null | undefined) {
  return Boolean(
    match
    && match.phase === "result"
    && /^Dragonoid Maximus(?:\x27s)? alternate win condition$/i.test(match.resultReason ?? ""),
  );
}

export function dragonoidMaximusWinner(match: MatchState | null | undefined): PlayerState | null {
  if (!match?.winner) return null;
  return match.players.find((player) => player.id === match.winner) ?? null;
}

export function dragonoidMaximusHeroCards(match: MatchState | null | undefined): GameCard[] {
  const winner = dragonoidMaximusWinner(match);
  if (!winner) return [];
  return DRAGONOID_MAXIMUS_HERO_CARD_IDS.flatMap((catalogId) => {
    const hero = winner.heroes.find((candidate) => candidate.catalogId === catalogId);
    return hero ? [hero] : [];
  });
}

export function dragonoidMaximusCard(match: MatchState | null | undefined): GameCard | null {
  const winner = dragonoidMaximusWinner(match);
  if (!match || !winner) return null;
  const selectedBakuganId = match.selected[winner.id];
  const selected = winner.bakugan.find((bakugan) => bakugan.id === selectedBakuganId);
  const orderedBakugan = selected
    ? [selected, ...winner.bakugan.filter((bakugan) => bakugan.id !== selected.id)]
    : winner.bakugan;
  for (const bakugan of orderedBakugan) {
    const top = bakugan.evoStack.at(-1);
    if (top?.catalogId === DRAGONOID_MAXIMUS_CARD_ID) return top;
  }
  return null;
}

export type AlternateWinCard = {name:string;art?:string;cardId?:string;zone:"hero"|"evo";slot?:number};
export type AlternateWinDefinition = {
  id:string; title:string; accent:string; duration:number; reducedDuration:number; cues:readonly TimedCue[];
  matches:(match:MatchState)=>boolean;
  requirements:(match:MatchState)=>AlternateWinCard[];
  source:(match:MatchState)=>AlternateWinCard;
  signature:"convergence"|"reveal";
};
export const alternateWinDefinitions: readonly AlternateWinDefinition[] = [{
  id:"dragonoid-maximus",title:"Dragonoid Maximus",accent:"#eb1d25",duration:4000,reducedDuration:900,cues:[{at:1200,sound:"hero-confirm"},{at:1370,sound:"hero-confirm-2"},{at:1540,sound:"hero-confirm-3"},{at:2400,sound:"alternate-impact"},{at:2700,sound:"alternate-victory"}],
  matches:isDragonoidMaximusResult,
  requirements:match=>DRAGONOID_MAXIMUS_HERO_CARD_IDS.map((id,index)=>{
    const card=dragonoidMaximusHeroCards(match).find(c=>c.catalogId===id);
    return {name:card?.displayName||card?.name||["Dan Kouzo","Wynton Styles","Lia Venegas"][index],art:card?.art,cardId:card?.id,zone:"hero"};
  }),
  source:match=>{
    const card=dragonoidMaximusCard(match)??undefined;
    const slot=card?(dragonoidMaximusWinner(match)?.bakugan.findIndex(b=>b.evoStack.at(-1)?.id===card.id)??-1)+1:undefined;
    return {name:"Dragonoid Maximus",art:card?.art??"/assets/cards/sets/ex/full/ex-2.webp",cardId:card?.id,zone:"evo",slot};
  },signature:"convergence",
}];
export function resolveAlternateWin(match:MatchState|null|undefined){
  if(!match||match.phase!=="result"||!match.winner)return null;
  return alternateWinDefinitions.find(d=>d.matches(match))??null;
}
export function alternateWinKey(match:MatchState|null|undefined){
  const definition=resolveAlternateWin(match);
  return definition&&match?match.id+":"+match.gameNumber+":"+match.winner+":"+definition.id:"";
}

