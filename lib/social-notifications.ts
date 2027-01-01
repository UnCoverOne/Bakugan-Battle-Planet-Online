import type {SocialAccountSummary} from "./social";

export type SocialNotificationInput =
 | {kind:"message";targetId:string;sender:string;account?:SocialAccountSummary;body:string}
 | {kind:"friend";targetId:string;sender:string}
 | {kind:"invite";targetId:string;sender:string;mode:"casual"|"ranked"};
export type SocialNotification=SocialNotificationInput & {id:string;revision:number;count:number};
export const SOCIAL_NOTIFICATION_DURATION=5000;
export const MAX_VISIBLE_SOCIAL_NOTIFICATIONS=3;
export const MAX_PENDING_SOCIAL_NOTIFICATIONS=24;
export function isSocialNotificationRoute(path:string){
 return !/^\/(?:play\/match|admin\/testing|profile\/records\/[^/]+\/replay)\/?$/.test(path);
}
export function enqueueSocialNotifications(current:readonly SocialNotification[],incoming:readonly SocialNotificationInput[]):SocialNotification[]{
 const next=[...current];
 for(const item of incoming){
  const key=item.kind+":"+item.targetId;
  const index=next.findIndex(entry=>entry.id===key);
  if(index>=0){
   if(item.kind==="message"){
    const old=next[index];
    next[index]={...item,id:key,revision:old.revision+1,count:old.count+1};
   }
   continue;
  }
  next.push({...item,id:key,revision:0,count:1});
 }
 // Preserve the on-screen cards and bound the backlog; the authoritative inbox keeps every event.
 return next.length>MAX_VISIBLE_SOCIAL_NOTIFICATIONS+MAX_PENDING_SOCIAL_NOTIFICATIONS
  ? [...next.slice(0,MAX_VISIBLE_SOCIAL_NOTIFICATIONS),...next.slice(-MAX_PENDING_SOCIAL_NOTIFICATIONS)] : next;
}
export function notificationText(item:SocialNotification){
 switch(item.kind){
  case "message":return {title:"New message",detail:item.count>1?item.count+" new messages":item.body||"Sent you a message."};
  case "friend":return {title:"Friend request",detail:"Would like to add you as a friend."};
  case "invite":return {title:"Game invitation",detail:"Invited you to a "+(item.mode==="ranked"?"Ranked":"Casual")+" lobby."};
 }
}
