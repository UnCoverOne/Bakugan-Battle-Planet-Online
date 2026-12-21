import {getRequestExecutionContext} from "vinext/shims/request-context";
import {notifySocialUsers} from "../../../../lib/social-presence-server";
import {scheduleLobbySignal} from "../../../../lib/lobby-realtime-server";
import { getDatabase } from "../../../../lib/account-server";
import { resolveLobbyIdentities } from "../../../../lib/lobby-identity-server";
import { createLobbySessionService } from "../../../../lib/lobby-session-server";
import { readLobbyChat,sendLobbyChat,markLobbyChatRead } from "../../../../lib/lobby-chat-server";
import { assertSameOrigin,enforceD1RateLimit,requestClientKey } from "../../../../lib/request-security";
import { AuthenticationError,AuthorizationError,ValidationError,serverErrorResponse } from "../../../../lib/server-errors";

export const dynamic="force-dynamic";
export async function POST(request:Request){
  try{
    assertSameOrigin(request);
    const database=await getDatabase(),identities=await resolveLobbyIdentities(database,request);
    if(!identities.primary)throw new AuthenticationError("Verified lobby identity required.");
    await enforceD1RateLimit(database,`lobby-chat:${requestClientKey(request)}`,120,60000);
    const raw=await request.text();
    if(new TextEncoder().encode(raw).byteLength>8192)throw new ValidationError("Chat request too large.");
    let body:Record<string,unknown>;
    try{const parsed=JSON.parse(raw);if(!parsed||typeof parsed!=="object"||Array.isArray(parsed))throw new Error();body=parsed;}catch{throw new ValidationError("Invalid chat request.");}
    if(typeof body.membershipId!=="string"||!body.membershipId)throw new AuthorizationError("Active lobby membership required.");
    const service=createLobbySessionService(database);
    const member=await service.activeMembership(identities.primary);
    if(member?.id!==body.membershipId)throw new AuthorizationError("Active lobby membership required.");
    let sent:number|undefined;
    if(body.action==="send"){
      if(typeof body.commandId!=="string")throw new ValidationError("Invalid chat command.");
      sent=await sendLobbyChat(database,identities.primary,member.id,body.commandId,body.message);
    }else if(body.action==="read"){
      if(typeof body.through!=="number")throw new ValidationError("Invalid chat cursor.");
      await markLobbyChatRead(database,identities.primary,member.id,body.through);
    }else if(body.action!=="history")throw new ValidationError("Unknown chat command.");
    if(body.before!==undefined&&(!Number.isSafeInteger(body.before)||Number(body.before)<1||body.action!=="history"))throw new ValidationError("Invalid history cursor.");
    if(body.after!==undefined&&(!Number.isSafeInteger(body.after)||Number(body.after)<0||body.before!==undefined))throw new ValidationError("Invalid chat revision.");
    const page=await readLobbyChat(database,identities.primary,member.id,typeof body.before==="number"?body.before:undefined,Date.now(),typeof body.after==="number"?body.after:undefined);
    if(sent||body.action==="read") {
      await scheduleLobbySignal(page.lobbyId,"lobby.chat-changed");
      const notify=async()=>{
        const members=await database.prepare("SELECT substr(identity_key,9) AS userId FROM lobby_memberships WHERE lobby_id=? AND left_at IS NULL AND expires_at>? AND identity_key LIKE 'account:%'")
          .bind(page.lobbyId,Date.now()).all<{userId:string}>();
        await notifySocialUsers((members.results??[]).map(member=>member.userId),{type:"lobby.chat-changed"});
      };
      const task=notify().catch(()=>{console.warn("Lobby chat notification unavailable; polling will recover.");});
      const context=getRequestExecutionContext();if(context)context.waitUntil(task);else await task;
    }
    return Response.json({...page,sent},{headers:{"cache-control":"no-store, max-age=0"}});
  }catch(error){return serverErrorResponse(error,crypto.randomUUID(),"Lobby chat unavailable.",{route:"/api/lobby/chat",method:"POST"});}
}
