import { AI_IDENTITY, aiIdentityText } from "./ai-identity";
import type { MatchResultRecord } from "./persistence";

export const RECORDS_PATH="/profile/records";
export const RECORD_MODES=["All","Training","Casual","Ranked"] as const;
export type RecordMode=typeof RECORD_MODES[number];
export type ReplayAvailability="checking"|"available"|"unavailable"|"unknown";
export function parseRecordMode(value:string|null):RecordMode{
  return RECORD_MODES.find(mode=>mode.toLowerCase()===value?.toLowerCase())??"All";
}
export function recordMode(record:Pick<MatchResultRecord,"mode">):Exclude<RecordMode,"All">|"Unknown"{
  switch(record.mode){case "training":return "Training";case "casual":case "online":return "Casual";case "ranked":return "Ranked";default:return "Unknown";}
}
export function recordFormat(record:Pick<MatchResultRecord,"format">){return record.format==="bo1"?"BO1":record.format==="bo3"?"BO3":"Unknown format";}
export function recordOutcome(result:string){
  return result==="Victor"||result==="Victory"?"Victory":result==="Defeat"?"Defeat":result==="Draw"?"Draw":result||"Unknown result";
}
export function recordTone(result:string){const outcome=recordOutcome(result);return outcome==="Victory"?"victory":outcome==="Defeat"?"defeat":"neutral";}
function time(value:string|undefined){const t=Date.parse(value??"");return Number.isFinite(t)?t:-Infinity;}
/** Legacy account records may lack display fields; sanitize a presentation
 * copy only. Never rewrite, infer, or discard the authoritative ledger. */
export function displayMatchRecord(record:MatchResultRecord):MatchResultRecord{
  const text=(value:unknown,fallback="",max=240)=>typeof value==="string"?value.trim().slice(0,max)||fallback:fallback;
  const optionalId=(value:unknown)=>typeof value==="string"&&value.trim()&&value.length<=160?value:undefined;
  const storage=record.replayStorage==="server"||record.replayStorage==="local"||record.replayStorage==="unavailable"?record.replayStorage:undefined;
  return {...record,result:text(record.result,"Unknown result",40),opponent:record.mode==="training"?AI_IDENTITY.name:text(record.opponent,"Unknown Brawler",80),
    score:text(record.score,"",40),reason:aiIdentityText(text(record.reason),record.mode==="training"),opponentUserId:optionalId(record.opponentUserId),
    replayId:optionalId(record.replayId),replayStorage:storage,
    log:Array.isArray(record.log)?record.log.filter(entry=>entry&&typeof entry.message==="string").map(entry=>record.mode==="training"&&String(entry.kind)!=="chat"?{...entry,message:aiIdentityText(entry.message,true)}:entry):undefined};
}
export function recentMatchRecords(history:readonly MatchResultRecord[],limit:number){
  const unique=new Map<string,MatchResultRecord>();
  for(const record of history){if(record.id&&!unique.has(record.id))unique.set(record.id,record);}
  return [...unique.values()].sort((a,b)=>{const at=time(a.at),bt=time(b.at);return at===bt?a.id.localeCompare(b.id):at>bt?-1:1;}).slice(0,Math.max(0,limit));
}
export function visibleMatchRecords(records:readonly MatchResultRecord[],mode:RecordMode){
  return mode==="All"?records:records.filter(record=>recordMode(record)===mode);
}
export function matchRecordsHref(mode:RecordMode="All",id?:string,playback=false){
  return RECORDS_PATH+(id?"/"+encodeURIComponent(id)+(playback?"/replay":""):"")+(mode==="All"?"":"?mode="+mode.toLowerCase());
}
export function recordDuration(record:Pick<MatchResultRecord,"at"|"startedAt">){
  const start=time(record.startedAt),end=time(record.at);
  if(!Number.isFinite(start)||!Number.isFinite(end)||start<0||end<start)return null;
  const seconds=Math.floor((end-start)/1000);
  const h=Math.floor(seconds/3600),m=Math.floor(seconds%3600/60),s=seconds%60;
  return [h?h+"h":"",m?m+"m":"",s+"s"].filter(Boolean).join(" ");
}
export function recordDate(value:string){
  const parsed=time(value);
  if(!Number.isFinite(parsed)||parsed===0)return "Date unavailable";
  return new Intl.DateTimeFormat(undefined,{day:"numeric",month:"short",year:"numeric",hour:"2-digit",minute:"2-digit"}).format(new Date(parsed));
}
export function replayAvailability(record:MatchResultRecord,serverIds:ReadonlySet<string>|null|undefined,local:ReadonlyMap<string,boolean|null>|undefined):ReplayAvailability{
  const id=record.replayId??record.id;
  if(record.replayStorage==="server"){
    if(serverIds===undefined)return "checking";
    if(serverIds===null)return "unknown";
    return serverIds.has(id)?"available":"unavailable";
  }
  if(record.replayStorage==="local"){
    const present=local?.get(id);
    return present===undefined?"checking":present===null?"unknown":present?"available":"unavailable";
  }
  return "unavailable";
}
export function canOpenRecording(state:ReplayAvailability){return state==="available"||state==="unknown";}
export function availabilityLabel(state:ReplayAvailability){
  switch(state){case "checking":return "Checking replay";case "available":return "Watch Replay";case "unknown":return "Try Replay";default:return "Replay unavailable";}
}
