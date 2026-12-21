import {getRequestExecutionContext} from "vinext/shims/request-context";

export type LobbySignal = "lobby.changed" | "lobby.chat-changed";

/** An internal post-commit event. The client always reloads authorized state via D1. */
export async function sendLobbySignal(namespace:DurableObjectNamespace,lobbyId:string,type:LobbySignal){
  if(!lobbyId)return;
  const response=await namespace.getByName(lobbyId).fetch(new Request("https://lobby.internal/notify",{
    method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({lobbyId,type}),
  }));
  if(!response.ok)throw new Error("Lobby push returned HTTP "+response.status);
}

/** Lost notifications are recovered by the slower HTTP fallback. */
export async function scheduleLobbySignal(lobbyId:string,type:LobbySignal){
  if(!lobbyId)return;
  const {env}=await import("cloudflare:workers");
  const task=sendLobbySignal(env.LOBBY_ROOMS,lobbyId,type).catch(error=>{
    console.error(JSON.stringify({event:"lobby_realtime_failed",kind:type,message:String(error)}));
  });
  const context=getRequestExecutionContext();
  if(context)context.waitUntil(task);
  else await task;
}
