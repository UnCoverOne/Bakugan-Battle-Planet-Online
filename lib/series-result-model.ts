import { AI_IDENTITY, isTrainingBot, aiIdentityText } from "./ai-identity";
import type { CompletedGame, SeriesEnd } from "./match-result-navigation";
import { rankForBp, rankProgress, type RankedSettlement } from "./ranked";

export type ResultSnapshot = {
  id:string; format?:string; mode?:string; rulesFormat?:string; meta?:string;
  series?:Record<string,number>; winner?:string; reason?:string; seriesEnd?:SeriesEnd;
  players?:{id:string;name:string;faction?:string;avatar?:string;userId?:string}[];
  games?:CompletedGame[]; rounds?:number; settlement?:RankedSettlement; recordId?:string;
};
export function buildSeriesResult(snapshot:ResultSnapshot,playerId:string){
  const end=snapshot.seriesEnd ?? {outcome:snapshot.winner?"winner":"unknown",winnerId:snapshot.winner,reason:snapshot.reason};
  const participants=(Array.isArray(snapshot.players)?snapshot.players:[]).map(player=>({...player,...(isTrainingBot(player.id)?{name:AI_IDENTITY.name,faction:AI_IDENTITY.faction,avatar:undefined,userId:undefined}:{}),score:Number.isSafeInteger(snapshot.series?.[player.id])?snapshot.series![player.id]:null,local:player.id===playerId}));
  participants.sort((a,b)=>Number(b.local)-Number(a.local));
  const outcome=end.outcome==="winner"?(end.winnerId===playerId?"victory":"defeat"):end.outcome;
  const settlement=snapshot.settlement, own=participants.find(p=>p.local);
  const win=settlement&&own?.userId===settlement.winnerUserId,loss=settlement&&own?.userId===settlement.loserUserId;
  const before=win?settlement!.winnerBefore:loss?settlement!.loserBefore:null;
  const after=win?settlement!.winnerAfter:loss?settlement!.loserAfter:null;
  const progression=before!==null&&after!==null&&Number.isFinite(before)&&Number.isFinite(after)?{before,after,delta:after-before,previousRank:rankForBp(before),...rankProgress(after)}:null;
  const training=participants.some(p=>isTrainingBot(p.id));
  const games=(Array.isArray(snapshot.games)?snapshot.games:[]).map(game=>({number:game.number,outcome:game.outcome==="winner"?(game.winnerId===playerId?"victory":"defeat"):game.outcome,reason:game.reason===undefined?undefined:aiIdentityText(game.reason,training)}));
  const wins=Object.values(snapshot.series??{}).reduce((sum,n)=>sum+(Number.isSafeInteger(n)&&n>=0?n:0),0);
  const gamesComplete=games.filter(g=>g.outcome==="victory"||g.outcome==="defeat").length===wins&&games.every((g,i)=>g.number===i+1);
  const reason=snapshot.seriesEnd?.forfeitingPlayerId?(snapshot.seriesEnd.forfeitingPlayerId===playerId?"You forfeited the series":"Your opponent forfeited the series")+(snapshot.seriesEnd.forfeitureReason==="expired"?" when lobby membership expired.":" by leaving the lobby."):end.reason??snapshot.reason;
  return {seriesId:snapshot.id,outcome,reason:reason===undefined?undefined:aiIdentityText(reason,training),mode:snapshot.mode,format:snapshot.format,rulesFormat:snapshot.rulesFormat,meta:snapshot.meta,participants,games,gamesComplete,rounds:snapshot.rounds,progression,recordId:snapshot.recordId};
}
export type SeriesResult=ReturnType<typeof buildSeriesResult>;
