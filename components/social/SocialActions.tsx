"use client";
import {useAppFields} from "../application/AppProvider";
import Link from "next/link";
import {useEffect,useLayoutEffect,useRef,useState} from "react";
import {ProfileAvatar} from "../profile/ProfileAvatar";
import {LucideIcon} from "../design-system/LucideIcon";
import {type SocialAccountSummary} from "../../lib/social";
import {useSocial} from "./SocialProvider";
import {messageRequest} from "./message-client";
import styles from "./SocialProvider.module.css";
import {PresenceIndicator} from "./PresenceIndicator";
export const profileHref=(account:SocialAccountSummary)=>"/brawlers/"+encodeURIComponent(account.userId);
export function SocialAvatar({account}:{account:SocialAccountSummary}){
 const {setOpen}=useSocial();
 return <Link href={profileHref(account)} className={styles.avatarLink} data-faction={account.faction} aria-label={"View "+account.displayName+" profile"} onClick={()=>setOpen(false)}>
  <ProfileAvatar profile={{name:account.displayName,avatar:account.avatar}} className={styles.avatar}/>
 </Link>;
}
export function Presence({account,showRelationship=false}:{account:SocialAccountSummary;showRelationship?:boolean}){
 const pending=showRelationship?(account.relationship==="incoming"?" · Friend request":account.relationship==="outgoing"?" · Request sent":""):"";
 return <PresenceIndicator account={account} suffix={pending}/>;
}
export function allAccounts(snapshot:ReturnType<typeof useSocial>["snapshot"],directAccounts:SocialAccountSummary[]=[]){
 const result=new Map(directAccounts.map(account=>[account.userId,account]));
 for(const account of [...snapshot.offlineBrawlers,...snapshot.onlineBrawlers,...snapshot.outgoingRequests,...snapshot.incomingRequests,...snapshot.friends])result.set(account.userId,account);
 return result;
}
export function SocialOptions({account,includeMessage=false}:{account:SocialAccountSummary;includeMessage?:boolean}){
 const {snapshot,inbox,outgoingInvitations,perform,refreshInbox,openConversation}=useSocial();
 const {notify}=useAppFields(["notify"]);
 const current=allAccounts(snapshot,inbox.accounts).get(account.userId)??account;
 const [open,setOpen]=useState(false),[busy,setBusy]=useState(false),[report,setReport]=useState(false),[reason,setReason]=useState(""),[error,setError]=useState("");
 const root=useRef<HTMLDivElement>(null),trigger=useRef<HTMLButtonElement>(null),panel=useRef<HTMLDivElement>(null);
 const [position,setPosition]=useState({top:0,right:0});
 const blocked=inbox.blockedIds.includes(account.userId);
 const pendingInvite=outgoingInvitations.find(invite=>invite.recipient.userId===current.userId);
 const close=()=>{setOpen(false);setReport(false);setError("");};
 useEffect(()=>{
  if(!open)return;
  panel.current?.querySelector<HTMLElement>("button:not(:disabled), textarea")?.focus();
  const outside=(e:PointerEvent)=>{if(!root.current?.contains(e.target as Node)){setOpen(false);setReport(false);}};
  const escape=(e:KeyboardEvent)=>{if(e.key==="Escape"){e.preventDefault();e.stopPropagation();setOpen(false);setReport(false);trigger.current?.focus();}};
  const scroll=(e:Event)=>{if(!(e.target instanceof Node)||!root.current?.contains(e.target)){setOpen(false);setReport(false);}};
  document.addEventListener("pointerdown",outside);document.addEventListener("keydown",escape,true);window.addEventListener("resize",scroll);document.addEventListener("scroll",scroll,true);
  return()=>{document.removeEventListener("pointerdown",outside);document.removeEventListener("keydown",escape,true);window.removeEventListener("resize",scroll);document.removeEventListener("scroll",scroll,true);};
 },[open]);
 useLayoutEffect(()=>{
  if(!open)return;
  const rect=trigger.current?.getBoundingClientRect(),height=panel.current?.getBoundingClientRect().height??0;
  if(rect)setPosition({top:Math.max(8,Math.min(rect.bottom+4,window.innerHeight-height-8)),right:Math.max(8,window.innerWidth-rect.right)});
 },[open,report,error]);
 const cancelInvitation=async()=>{
  if(busy||!pendingInvite)return;
  setBusy(true);setError("");
  try{await perform("cancel-invite",undefined,pendingInvite.id);close();trigger.current?.focus();}
  catch(cause){setError(cause instanceof Error?cause.message:"Could not cancel invitation.");}
  finally{setBusy(false);}
 };
 const run=async(action:string)=>{
  if(busy)return;setBusy(true);setError("");
  try{
   if(action==="block"||action==="unblock"||action==="report"){
    await messageRequest("",{action,peer:current.userId,...(action==="report"?{reason}:{})});
    await refreshInbox();notify(action==="report"?"Report submitted.":action==="block"?"Messages blocked.":"Messages unblocked.");setReason("");
   }else await perform(action,current);
   close();trigger.current?.focus();
  }catch(cause){setError(cause instanceof Error?cause.message:"Social action failed.");}
  finally{setBusy(false);}
 };
 return <div className={styles.optionsRoot} ref={root}>
  <button data-bb-control="button" ref={trigger} type="button" className={styles.iconButton} aria-label={"Options for "+current.displayName} aria-expanded={open} aria-haspopup="dialog" onClick={()=>{
   if(open){close();return;}
   const rect=trigger.current?.getBoundingClientRect();
   if(rect)setPosition({top:Math.max(8,Math.min(rect.bottom+4,window.innerHeight-310)),right:Math.max(8,window.innerWidth-rect.right)});
   setOpen(true);
  }}><LucideIcon name="ellipsis"/></button>
  {open&&<div ref={panel} className={styles.optionsMenu} role="dialog" aria-label={"Actions for "+current.displayName} style={position}>
   {report?<form onSubmit={e=>{e.preventDefault();void run("report");}} className={styles.reportForm}>
    <label>Report {current.displayName}<textarea className="bb-field" autoFocus maxLength={1800} minLength={20} required value={reason} onChange={e=>setReason(e.target.value)} placeholder="Describe the issue…"/></label>
    <small>Your description and this Brawler’s account are sent to administrators. Private messages are not attached.</small>
    <button className="bb-button bb-button--primary" disabled={busy||reason.trim().length<20} type="submit">Submit report</button>
    <button className="bb-button" type="button" onClick={()=>setReport(false)}>Back</button>
   </form>:<>
    {includeMessage&&<button data-bb-control="button" type="button" onClick={()=>{close();openConversation(current);}}>Message</button>}
    {current.relationship==="none"&&<button data-bb-control="button" type="button" disabled={busy} onClick={()=>void run("request-friend")}>Add friend</button>}
    {current.relationship==="incoming"&&<><button data-bb-control="button" type="button" disabled={busy} onClick={()=>void run("accept-friend")}>Accept friend request</button><button data-bb-control="button" type="button" disabled={busy} onClick={()=>void run("decline-friend")}>Decline friend request</button></>}
    {current.relationship==="outgoing"&&<button data-bb-control="button" type="button" disabled={busy} onClick={()=>void run("cancel-friend")}>Cancel friend request</button>}
    {current.relationship==="friend"&&<button data-bb-control="button" type="button" disabled={busy} onClick={()=>void run("remove-friend")}>Remove friend</button>}
    <button data-bb-control="button" type="button" disabled={busy||(!snapshot.activeLobby&&!pendingInvite)} title={pendingInvite?"Cancel pending invitation":snapshot.activeLobby?"Invite to your lobby":"Host a lobby with an open slot first."} onClick={()=>void (pendingInvite?cancelInvitation():run("invite"))}>{pendingInvite?"Cancel invitation":"Invite to lobby"}</button>
    <button data-bb-control="button" type="button" disabled={busy} onClick={()=>void run(blocked?"unblock":"block")}>{blocked?"Unblock messages":"Block messages"}</button>
    <button data-bb-control="button" type="button" disabled={busy} onClick={()=>setReport(true)}>Report Brawler</button>
   </>}
   {error&&<p role="alert" className={styles.error}>{error}</p>}
  </div>}
 </div>;
}
export function SocialAccountActions({account,compact=false}:{account:SocialAccountSummary;compact?:boolean}){return <div data-compact={compact} className={styles.optionsRoot}><SocialOptions account={account} includeMessage/></div>;}

