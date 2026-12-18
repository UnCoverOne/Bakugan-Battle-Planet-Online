import {useCallback,useEffect,useMemo,useRef,useState} from "react";
import type {LobbyInviteSummary,OutgoingLobbyInviteSummary} from "../../lib/social";
import {readJsonResponse} from "../../lib/json-response";

type Inbox={accountId:string;incoming:LobbyInviteSummary[];outgoing:OutgoingLobbyInviteSummary[];error:string;loaded:boolean;offset:number};
const emptyIncoming:LobbyInviteSummary[]=[],emptyOutgoing:OutgoingLobbyInviteSummary[]=[];
const empty=(accountId:string):Inbox=>({accountId,incoming:emptyIncoming,outgoing:emptyOutgoing,error:"",loaded:false,offset:0});

export function useInvitationInbox(accountId?:string){
  const [state,setState]=useState<Inbox>(),[clock,setClock]=useState(()=>Date.now());
  const pending=useRef<Promise<void>|null>(null),queued=useRef(false),generation=useRef(0),revision=useRef(0),retryAt=useRef(0);
  const active=useRef(accountId);active.current=accountId;
  const current=accountId&&state?.accountId===accountId?state:undefined;
  useEffect(()=>{
    const epoch=generation.current+1;
    generation.current=epoch;pending.current=null;queued.current=false;retryAt.current=0;setState(undefined);
    return()=>{generation.current=epoch+1;};
  },[accountId]);
  const refreshInvitations=useCallback(()=>{
    if(!accountId||active.current!==accountId||Date.now()<retryAt.current)return Promise.resolve();
    if(pending.current){queued.current=true;return pending.current;}
    const token=generation.current;
    const run=async()=>{
      do{
        queued.current=false;const readRevision=revision.current;
        try{
          const response=await fetch("/api/social?action=invitations",{cache:"no-store",headers:{"x-social-account":accountId},signal:AbortSignal.timeout(8000)});
          const data=await readJsonResponse(response,"Invalid invitation response.") as {accountId?:string;invitations?:LobbyInviteSummary[];outgoing?:OutgoingLobbyInviteSummary[];serverTime?:number;error?:string};
          if(token!==generation.current||active.current!==accountId)return;
          if(readRevision!==revision.current){queued.current=true;continue;}
          if(!response.ok){
            if(response.status===429)retryAt.current=Date.now()+Math.max(1,Number(response.headers.get("retry-after"))||15)*1000;
            throw new Error(data.error??"Invitation service unavailable.");
          }
          if(data.accountId!==accountId||!Array.isArray(data.invitations)||!Array.isArray(data.outgoing)||!Number.isFinite(data.serverTime))throw new Error("Invalid invitation response.");
          const receivedAt=Date.now();
          setClock(receivedAt);
          setState({accountId,incoming:data.invitations,outgoing:data.outgoing,error:"",loaded:true,offset:data.serverTime!-receivedAt});
        }catch(error){
          if(token!==generation.current||active.current!==accountId)return;
          if(readRevision!==revision.current){queued.current=true;continue;}
          setState(previous=>({...((previous?.accountId===accountId)?previous:empty(accountId)),error:error instanceof Error?error.message:"Could not refresh invitations."}));
        }
      }while(token===generation.current&&queued.current&&Date.now()>=retryAt.current);
    };
    const promise=run().finally(()=>{if(pending.current===promise)pending.current=null;});
    pending.current=promise;return promise;
  },[accountId]);
  const confirmOutgoing=useCallback((invitation:OutgoingLobbyInviteSummary,serverTime:number)=>{
    if(!accountId||active.current!==accountId)return;
    revision.current++;retryAt.current=0;
    const receivedAt=Date.now();setClock(receivedAt);
    setState(previous=>{const base=previous?.accountId===accountId?previous:empty(accountId);
      return {...base,outgoing:[invitation,...base.outgoing.filter(item=>item.id!==invitation.id)],offset:serverTime-receivedAt};});
  },[accountId]);
  const resolveInvitation=useCallback((id:string)=>{
    if(!accountId||active.current!==accountId)return;
    revision.current++;
    setState(previous=>previous?.accountId===accountId?{...previous,incoming:previous.incoming.filter(item=>item.id!==id),outgoing:previous.outgoing.filter(item=>item.id!==id)}:previous);
  },[accountId]);
  const {incoming,outgoing,nextExpiry}=useMemo(()=>{
    const now=clock+(current?.offset??0);
    const incoming=current?.incoming.filter(item=>item.expiresAt>now)??emptyIncoming;
    const outgoing=current?.outgoing.filter(item=>item.expiresAt>now)??emptyOutgoing;
    return {incoming,outgoing,nextExpiry:Math.min(...incoming.map(item=>item.expiresAt),...outgoing.map(item=>item.expiresAt))};
  },[current,clock]);
  useEffect(()=>{
    if(!Number.isFinite(nextExpiry))return;
    const timeout=setTimeout(()=>setClock(Date.now()),Math.max(0,nextExpiry-Date.now()-(current?.offset??0))+5);
    return()=>clearTimeout(timeout);
  },[nextExpiry,current?.offset]);
  return {invitations:incoming,outgoingInvitations:outgoing,invitationError:current?.error??"",invitationsLoaded:Boolean(current?.loaded),refreshInvitations,confirmOutgoing,resolveInvitation};
}
