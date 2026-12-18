import { useCallback, useEffect, useRef, useState } from "react";
import type { LobbyInviteSummary, OutgoingLobbyInviteSummary } from "../../lib/social";

type Inbox = {accountId:string;incoming:LobbyInviteSummary[];outgoing:OutgoingLobbyInviteSummary[];error:string};
const emptyIncoming: LobbyInviteSummary[]=[];
const emptyOutgoing: OutgoingLobbyInviteSummary[]=[];

/** The server owns expiry; the socket merely prompts a fetch. Polling recovers missed events. */
export function useInvitationInbox(accountId?:string) {
  const [state,setState]=useState<Inbox>();
  const pending=useRef<Promise<void>|null>(null);
  const queued=useRef(false);
  const generation=useRef(0);
  const current=accountId&&state?.accountId===accountId?state:undefined;
  useEffect(()=>{
    generation.current++;
    pending.current=null;
    queued.current=false;
    setState(undefined);
    return ()=>{generation.current++;};
  },[accountId]);
  const refreshInvitations=useCallback(()=>{
    if(!accountId)return Promise.resolve();
    if(pending.current){queued.current=true;return pending.current;}
    const token=generation.current;
    const run=async()=>{
      do {
        queued.current=false;
        try {
          const response=await fetch("/api/social?action=invitations",{cache:"no-store",signal:AbortSignal.timeout(8000)});
          if(!response.ok)throw new Error("Invitation service unavailable.");
          const data=await response.json() as {accountId:string;invitations:LobbyInviteSummary[];outgoing:OutgoingLobbyInviteSummary[]};
          if(token!==generation.current)return;
          if(data.accountId!==accountId||!Array.isArray(data.invitations)||!Array.isArray(data.outgoing))throw new Error("Invalid invitation response.");
          setState({accountId,incoming:data.invitations,outgoing:data.outgoing,error:""});
        }catch(error){
          if(token!==generation.current)return;
          setState(previous=>({accountId,incoming:previous?.accountId===accountId?previous.incoming:emptyIncoming,
            outgoing:previous?.accountId===accountId?previous.outgoing:emptyOutgoing,
            error:error instanceof Error?error.message:"Could not refresh invitations."}));
        }
      }while(token===generation.current&&queued.current);
    };
    const promise=run().finally(()=>{if(pending.current===promise)pending.current=null;});
    pending.current=promise;
    return promise;
  },[accountId]);
  return {invitations:current?.incoming??emptyIncoming,outgoingInvitations:current?.outgoing??emptyOutgoing,
    invitationError:current?.error??"",invitationsLoaded:Boolean(current),refreshInvitations};
}
