"use client";

import {useMemo,useState} from "react";
import type {GameCard,MatchState} from "../../../lib/game";
import type {Seat} from "../../../lib/testing/scenario";
import {applyTestIntervention,TEST_EDIT_LIMIT,type TestEdit} from "../../../lib/testing/intervention";

export type EditorScope="match"|"player"|"bakugan"|"rules";
export const readField=(state:MatchState,scope:EditorScope,field:string,seat:Seat="A",slot=0):unknown=>{
 const player=state.players[seat==="A"?0:1];
 const target=scope==="match"?state:scope==="player"?player:scope==="bakugan"?player.bakugan[slot]:state.rules;
 return (target as Record<string,unknown>|undefined)?.[field]??null;
};
const sameSet=(edit:TestEdit,scope:EditorScope,field:string,seat:Seat,slot:number)=>
 edit.type==="set"&&edit.scope===scope&&edit.field===field
 &&(scope==="match"||scope==="rules"||edit.seat===seat)
 &&(scope!=="bakugan"||edit.type==="set"&&edit.slot===slot);

/** Collapse repeated scalar changes without changing the order of other pending operations. */
export function replaceDraftSet(state:MatchState,edits:TestEdit[],scope:EditorScope,field:string,value:unknown,seat:Seat="A",slot=0):TestEdit[]{
 const next=edits.filter(edit=>!sameSet(edit,scope,field,seat,slot));
 if(JSON.stringify(readField(state,scope,field,seat,slot))===JSON.stringify(value))return next;
 next.push({type:"set",scope,field,value,...(scope==="player"||scope==="bakugan"?{seat}:{}),...(scope==="bakugan"?{slot}:{})});
 return next;
}
/** Use the exact deterministic testing reducer to preview the whole atomic batch. */
export function previewDraft(state:MatchState,pending:TestEdit[],cards?:ReadonlyMap<string,GameCard>):{value:MatchState;error:string}{
 if(!pending.length)return {value:state,error:""};
 try{return {value:applyTestIntervention(state,{label:"Preview",edits:pending},cards),error:""};}
 catch(cause){return {value:state,error:cause instanceof Error?cause.message:"Invalid staged intervention."};}
}
export function useInterventionDraft(state:MatchState,cards?:ReadonlyMap<string,GameCard>){
 const [pending,setPending]=useState<TestEdit[]>([]);
 const [message,setMessage]=useState("");
 const preview=useMemo(()=>previewDraft(state,pending,cards),[state,pending,cards]);
 const stageBatch=(edits:TestEdit[])=>{
  if(!edits.length)return false;
  if(pending.length+edits.length>TEST_EDIT_LIMIT){
   setMessage("A single intervention supports up to 32 operations. Review or apply the current changes first.");
   return false;
  }
  setPending(current=>[...current,...edits]);setMessage("");
  return true;
 };
 const stage=(edit:TestEdit)=>stageBatch([edit]);
 const stageSet=(scope:EditorScope,field:string,value:unknown,seat:Seat="A",slot=0)=>{
  const next=replaceDraftSet(state,pending,scope,field,value,seat,slot);
  if(next.length>TEST_EDIT_LIMIT){setMessage("The 32-edit limit has been reached.");return;}
  setPending(next);setMessage("");
 };
 const stagedValue=<T,>(scope:EditorScope,field:string,defaultValue:T,seat:Seat="A",slot=0):T=>
  (readField(preview.value,scope,field,seat,slot)??defaultValue) as T;
 return {pending,setPending,preview,message,setMessage,stageBatch,stage,stageSet,stagedValue};
}
