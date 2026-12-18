import type {AccountDatabase} from "./account-server";
import {createLobbySessionService} from "./lobby-session-server";
import type {ActiveSocialLobby} from "./social";

type ManagedInviteLobby=ActiveSocialLobby&{id:string;hostMemberId:string};
export async function managedInvitableLobby(db:AccountDatabase,userId:string):Promise<ManagedInviteLobby|null>{
  const service=createLobbySessionService(db);
  const identity={kind:"account" as const,id:userId};
  const room=await service.read(identity,false);
  const member=room?.members[0];
  if(!room||room.mode==="training"||room.currentSeriesId||room.members.length!==1||!member||member.expiresAt<=Date.now())return null;
  return {id:room.id,hostMemberId:member.id,code:room.code,format:room.configuration.structure,rulesFormat:room.configuration.format,openSlots:1};
}
