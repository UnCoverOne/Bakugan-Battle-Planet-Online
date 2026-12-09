import type { GameCard, MatchState, PlayerState } from "../../lib/game";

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

export const ALTERNATE_WIN_SETTLED_EVENT = "bakugan:alternate-win-settled";
export type AlternateWinCard = {name:string;art?:string;card?:GameCard;zone:"hero"|"evo";slot?:number};
export type AlternateWinCue={at:number;frequency:number;end:number;duration:number;wave:OscillatorType;gain:number};
export type AlternateWinDefinition = {
  id:string; title:string; accent:string; duration:number; reducedDuration:number; cues:readonly AlternateWinCue[];
  matches:(match:MatchState)=>boolean;
  requirements:(match:MatchState)=>AlternateWinCard[];
  source:(match:MatchState)=>AlternateWinCard;
  signature:"convergence"|"reveal";
};
export const alternateWinDefinitions: readonly AlternateWinDefinition[] = [{
  id:"dragonoid-maximus",title:"Dragonoid Maximus",accent:"#eb1d25",duration:4000,reducedDuration:900,cues:[{at:1200,frequency:294,end:370,duration:.11,wave:"triangle",gain:.72},{at:1370,frequency:370,end:466,duration:.11,wave:"triangle",gain:.78},{at:1540,frequency:466,end:587,duration:.12,wave:"triangle",gain:.84},{at:2400,frequency:118,end:54,duration:.28,wave:"sawtooth",gain:1.15},{at:2700,frequency:392,end:784,duration:.48,wave:"triangle",gain:1}],
  matches:isDragonoidMaximusResult,
  requirements:match=>DRAGONOID_MAXIMUS_HERO_CARD_IDS.map((id,index)=>{
    const card=dragonoidMaximusHeroCards(match).find(c=>c.catalogId===id);
    return {name:card?.displayName||card?.name||["Dan Kouzo","Wynton Styles","Lia Venegas"][index],art:card?.art,card,zone:"hero"};
  }),
  source:match=>{
    const card=dragonoidMaximusCard(match)??undefined;
    const slot=(dragonoidMaximusWinner(match)?.bakugan.findIndex(b=>b.evoStack.at(-1)?.id===card?.id)??-1)+1;
    return {name:"Dragonoid Maximus",art:card?.art??"/assets/cards/sets/ex/full/ex-2.webp",card,zone:"evo",slot};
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

const settledAlternateWins=new Set<string>();
export function markAlternateWinSettled(key:string){settledAlternateWins.add(key);if(settledAlternateWins.size>32){const first=settledAlternateWins.values().next().value;if(first)settledAlternateWins.delete(first);}}
export function alternateWinSettled(key:string){return settledAlternateWins.has(key);}
