import type { CompletedGame, SeriesEnd } from "./match-result-navigation";
import { rankForBp, rankProgress, type RankedSettlement } from "./ranked";

export type ResultSnapshot = {
  id:string; format?:string; mode?:string; rulesFormat?:string; meta?:string;
  series?:Record<string,number>; winner?:string; reason?:string; seriesEnd?:SeriesEnd;
  players?:{id:string;name:string;faction?:string;userId?:string}[];
  games?:CompletedGame[]; rounds?:number; settlement?:RankedSettlement; recordId?:string;
};
export function buildSeriesResult(snapshot:ResultSnapshot,playerId:string){
  const end=snapshot.seriesEnd ?? {outcome:snapshot.winner?"winner":"unknown",winnerId:snapshot.winner,reason:snapshot.reason};
  const participants=(snapshot.players??[]).map(player=>({...player,score:Number.isSafeInteger(snapshot.series?.[player.id])?snapshot.series![player.id]:null,local:player.id===playerId}));
  participants.sort((a,b)=>Number(b.local)-Number(a.local));
  const outcome=end.outcome==="winner"?(end.winnerId===playerId?"victory":"defeat"):end.outcome;
  const settlement=snapshot.settlement, own=participants.find(p=>p.local);
  const win=settlement&&own?.userId===settlement.winnerUserId,loss=settlement&&own?.userId===settlement.loserUserId;
  const before=win?settlement!.winnerBefore:loss?settlement!.loserBefore:null;
  const after=win?settlement!.winnerAfter:loss?settlement!.loserAfter:null;
  const progression=before!==null&&after!==null&&Number.isFinite(before)&&Number.isFinite(after)?{before,after,delta:after-before,previousRank:rankForBp(before),...rankProgress(after)}:null;
  const games=(snapshot.games??[]).map(game=>({number:game.number,outcome:game.outcome==="winner"?(game.winnerId===playerId?"victory":"defeat"):game.outcome,reason:game.reason}));
  return {seriesId:snapshot.id,outcome,reason:end.reason??snapshot.reason,mode:snapshot.mode,format:snapshot.format,rulesFormat:snapshot.rulesFormat,meta:snapshot.meta,participants,games,rounds:snapshot.rounds,progression,recordId:snapshot.recordId};
}
export type SeriesResult=ReturnType<typeof buildSeriesResult>;
