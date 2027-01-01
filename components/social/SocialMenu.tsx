"use client";
import {LoadingStatus} from "../application/LoadingIndicator";
import {useEffect,useRef,useState,type ReactNode} from "react";
import {LucideIcon,type LucideIconName} from "../design-system/LucideIcon";
import {useAppFields} from "../application/AppProvider";
import {AccountRequired} from "../application/AccountRequired";
import {sortSocialAccounts,type SocialAccountSummary} from "../../lib/social";
import {useSocial,type SocialTab} from "./SocialProvider";
import {SocialNotifications} from "./SocialNotifications";
import {Conversation} from "./Conversation";
import styles from "./SocialProvider.module.css";
import {SocialAvatar,Presence,SocialOptions,allAccounts} from "./SocialActions";
const tabs:{name:SocialTab;icon:LucideIconName}[]=[{name:"Brawlers",icon:"users"},{name:"Messages",icon:"message-square"},{name:"Requests",icon:"inbox"}];
function Badge({count}:{count:number}){return count>0?<span className={styles.badge} aria-label={count+" unread"}>{count>99?"99+":count}</span>:null;}
export function SocialMenuButton(){
 const {snapshot,invitations,inbox,open,setOpen}=useSocial(),count=(snapshot.unreadCount+invitations.filter(item=>item.availability==="open").length)+inbox.unreadCount;
 return <button data-bb-control="button" type="button" className={styles.socialButton} aria-label={"Social menu"+(count?", "+count+" outstanding notifications":"")} aria-haspopup="dialog" aria-expanded={open} aria-controls="social-drawer" onClick={()=>setOpen(!open)}>
  <LucideIcon name="users" size={23}/><Badge count={count}/>
 </button>;
}
function ActionButton({children,onClick,disabled=false}:{children:ReactNode;onClick():void;disabled?:boolean}){
 return <button type="button" className="bb-button" disabled={disabled} onClick={onClick}>{children}</button>;
}
function BrawlerRow({account,subtitle}:{account:SocialAccountSummary;subtitle?:string}){
 const {inbox,openConversation}=useSocial();
 const count=inbox.conversations.find(item=>item.peerId===account.userId)?.unread??0;
 return <div className={styles.row}>
  <SocialAvatar account={account}/>
  <button data-bb-control="button" type="button" className={styles.identity} onClick={()=>openConversation(account)}>
   <strong>{account.displayName}</strong>{subtitle?<small>{subtitle}</small>:<Presence account={account} showRelationship/>}
  </button>
  <div className={styles.badgeSlot}>{count>0&&<button data-bb-control="button" type="button" aria-label={count+" unread messages from "+account.displayName} onClick={()=>openConversation(account)}><Badge count={count}/></button>}</div>
  <SocialOptions account={account}/>
 </div>;
}
function Brawlers({query,setQuery,collapsed,setCollapsed}:{query:string;setQuery(value:string):void;collapsed:string[];setCollapsed(value:string[]):void}){
 const {snapshot,loading}=useSocial();
 const friends=sortSocialAccounts(snapshot.friends),friendIds=new Set(friends.map(a=>a.userId));
 const pending=new Map([...snapshot.incomingRequests,...snapshot.outgoingRequests].map(a=>[a.userId,a]));
 const decorate=(account:SocialAccountSummary)=>({...account,relationship:pending.get(account.userId)?.relationship??account.relationship});
 const online=sortSocialAccounts(snapshot.onlineBrawlers.filter(a=>!friendIds.has(a.userId)).map(decorate));
 const onlineIds=new Set(online.map(a=>a.userId));
 const offline=sortSocialAccounts(snapshot.offlineBrawlers.filter(a=>!friendIds.has(a.userId)&&!onlineIds.has(a.userId)).map(decorate));
 const groups=[{name:"Friends",accounts:friends,count:friends.filter(a=>a.online).length+"/"+friends.length},{name:"Online",accounts:online,count:String(online.length)},{name:"Offline",accounts:offline,count:String(offline.length)}];
 const needle=query.trim().toLocaleLowerCase();
 return <>
  <div className={styles.search}><LucideIcon name="search" size={18}/><input data-bb-control="field" aria-label="Search Brawlers" type="search" placeholder="Search Brawlers…" value={query} onChange={e=>setQuery(e.target.value)}/></div>
  <div className={styles.list}>
   {groups.map(group=>{
    const matches=group.accounts.filter(a=>a.displayName.toLocaleLowerCase().includes(needle));
    if(needle&&!matches.length)return null;
    const expanded=Boolean(needle)||!collapsed.includes(group.name);
    return <section key={group.name}>
     <button data-bb-control="button" type="button" aria-expanded={expanded} className={styles.group} disabled={Boolean(needle)} onClick={()=>setCollapsed(collapsed.includes(group.name)?collapsed.filter(name=>name!==group.name):[...collapsed,group.name])}>
      <LucideIcon name={expanded?"chevron-down":"chevron-right"} size={15}/><span>{group.name}</span><small>{needle?matches.length:group.count}</small>
     </button>
     {expanded&&matches.map(account=><BrawlerRow key={account.userId} account={account}/>)}
     {expanded&&!matches.length&&!loading&&<p className={styles.empty}>No {group.name.toLowerCase()} Brawlers.</p>}
    </section>;
   })}
   {needle&&!groups.some(g=>g.accounts.some(a=>a.displayName.toLocaleLowerCase().includes(needle)))&&<p className={styles.empty}>No matching Brawlers.</p>}
   {loading&&!friends.length&&!online.length&&!offline.length&&<LoadingStatus className={styles.empty} label="Loading Brawlers…"/>}
  </div>
 </>;
}
function Inbox(){
 const {inbox,snapshot,messageError,inboxRevision,loading}=useSocial(),{authUser}=useAppFields(["authUser"]);
 const accounts=allAccounts(snapshot,inbox.accounts);
 const items=inbox.conversations.flatMap(item=>{const account=accounts.get(item.peerId);return account?[{item,account}]:[];});
 return <div className={styles.list}>
  {items.map(({item,account})=><BrawlerRow key={account.userId} account={account} subtitle={(item.latest.senderId===authUser?.id?"You: ":"")+item.latest.body}/>)}
  {!items.length&&!messageError&&(inboxRevision===0||loading&&inbox.conversations.length>0?<LoadingStatus className={styles.empty} label="Loading conversations…"/>:<p className={styles.empty}>No conversations yet. Select a Brawler to start messaging.</p>)}
 </div>;
}
function Requests(){
 const {snapshot,invitations,outgoingInvitations,invitationError,invitationsLoaded,refreshInvitations,perform,openConversation,highlightedRequest}=useSocial();
 const [busy,setBusy]=useState(""),[error,setError]=useState("");
 const list=useRef<HTMLDivElement>(null);
 useEffect(()=>{
  if(!highlightedRequest)return;
  const frame=requestAnimationFrame(()=>{
   const target=list.current?.querySelector<HTMLElement>('[data-highlighted="true"]');
   target?.scrollIntoView({block:"nearest"});
   target?.focus({preventScroll:true});
  });
  return()=>cancelAnimationFrame(frame);
 },[highlightedRequest]);
 const act=async(action:string,account?:SocialAccountSummary,invite?:{id:string})=>{
  if(busy)return;setBusy(account?.userId??invite?.id??action);setError("");
  try{await perform(action,account,invite?.id);}catch(cause){setError(cause instanceof Error?cause.message:"Request failed.");}
  finally{setBusy("");}
 };
 return <div ref={list} className={styles.list}>
  {error&&<p className={styles.error} role="alert">{error}</p>}
  <section><h3 className={styles.groupLabel}>Incoming lobby invitations <small>{invitations.length}</small></h3>
   {invitationError&&<div role="status">{invitationError} <button type="button" className="bb-button" onClick={()=>void refreshInvitations()}>Retry</button></div>}
   {invitations.map(invite=><article key={invite.id} className={styles.request} tabIndex={-1} data-highlighted={highlightedRequest==="invite:"+invite.id||undefined}>
    <div className={styles.requestIdentity}><SocialAvatar account={invite.inviter}/><button data-bb-control="button" type="button" className={styles.identity} onClick={()=>openConversation(invite.inviter)}><strong>{invite.inviter.displayName}</strong><small>{invite.mode} · {invite.meta} · {invite.rulesFormat} · {invite.format==="bo3"?"Best of 3":"Best of 1"}</small></button></div>
    {invite.availability!=="open" ? <span>{{full:"Lobby full",closed:"Lobby closed",started:"Match started",busy:"Already in a lobby"}[invite.availability]}</span> :
    <div className={styles.requestActions}><button type="button" disabled={Boolean(busy)} className="bb-button bb-button--primary" onClick={()=>void act("accept-invite",undefined,invite)}>Join lobby</button><ActionButton disabled={Boolean(busy)} onClick={()=>void act("decline-invite",undefined,invite)}>Decline</ActionButton></div>}
   </article>)}
   {!invitationError&&!invitationsLoaded&&<p role="status" className={styles.empty}>Loading invitations…</p>}
   {!invitationError&&invitationsLoaded&&!invitations.length&&<p className={styles.empty}>No incoming lobby invitations.</p>}
  </section>
  <section><h3 className={styles.groupLabel}>Outgoing lobby invitations <small>{outgoingInvitations.length}</small></h3>
   {outgoingInvitations.map(invite=><article key={invite.id} className={styles.request}>
    <div className={styles.requestIdentity}><SocialAvatar account={invite.recipient}/><button data-bb-control="button" type="button" className={styles.identity} onClick={()=>openConversation(invite.recipient)}><strong>{invite.recipient.displayName}</strong><small>{invite.mode} · {invite.meta} · {invite.availability==="open"?"Awaiting response":invite.availability==="full"?"Lobby full":invite.availability==="busy"?"Brawler in lobby":"Lobby unavailable"}</small></button></div>
    <div className={styles.requestActions}><ActionButton disabled={Boolean(busy)} onClick={()=>void act("cancel-invite",undefined,invite)}>Cancel invitation</ActionButton></div>
   </article>)}
   {!invitationError&&invitationsLoaded&&!outgoingInvitations.length&&<p className={styles.empty}>No outgoing lobby invitations.</p>}
  </section>
  <section><h3 className={styles.groupLabel}>Incoming friend requests <small>{snapshot.incomingRequests.length}</small></h3>
   {snapshot.incomingRequests.map(account=><article key={account.userId} className={styles.request} tabIndex={-1} data-highlighted={highlightedRequest==="friend:"+account.userId||undefined}><div className={styles.requestIdentity}><SocialAvatar account={account}/><button data-bb-control="button" type="button" className={styles.identity} onClick={()=>openConversation(account)}><strong>{account.displayName}</strong><Presence account={account}/></button></div><div className={styles.requestActions}><ActionButton disabled={Boolean(busy)} onClick={()=>void act("accept-friend",account)}>Accept</ActionButton><ActionButton disabled={Boolean(busy)} onClick={()=>void act("decline-friend",account)}>Decline</ActionButton></div></article>)}
   {!snapshot.incomingRequests.length&&<p className={styles.empty}>No incoming requests.</p>}
  </section>
  <section><h3 className={styles.groupLabel}>Outgoing friend requests <small>{snapshot.outgoingRequests.length}</small></h3>
   {snapshot.outgoingRequests.map(account=>(
    <article key={account.userId} className={styles.request}>
     <div className={styles.requestIdentity}>
      <SocialAvatar account={account}/>
      <button data-bb-control="button" type="button" className={styles.identity} onClick={()=>openConversation(account)}>
       <strong>{account.displayName}</strong><small>Awaiting response</small>
      </button>
     </div>
     <div className={styles.requestActions}>
      <ActionButton disabled={Boolean(busy)} onClick={()=>void act("cancel-friend",account)}>Cancel</ActionButton>
     </div>
    </article>
   ))}
   {!snapshot.outgoingRequests.length&&<p className={styles.empty}>No outgoing requests.</p>}
  </section>
 </div>;
}
export function SocialDrawer(){
 const {authUser}=useAppFields(["authUser"]);
 const {snapshot,invitations,inbox,open,setOpen,tab,setTab,peer,setPeer,socialError,messageError,refresh,refreshInbox}=useSocial();
 const dialog=useRef<HTMLDialogElement>(null);
 const [query,setQuery]=useState(""),[collapsed,setCollapsed]=useState<string[]>([]);
 useEffect(()=>{
  const node=dialog.current;if(!open||!node)return;
  const overflow=document.body.style.overflow;
  const previous=document.activeElement instanceof HTMLElement?document.activeElement:null;
  document.body.style.overflow="hidden";node.showModal();
  return()=>{
    if(node.open)node.close();
    document.body.style.overflow=overflow;
    if(previous?.isConnected&&(document.activeElement===document.body||node.contains(document.activeElement)))previous.focus();
  };
 },[open]);
 if(!open)return null;
 const current=peer?(allAccounts(snapshot,inbox.accounts).get(peer.userId)??peer):null;
 return <dialog data-bb-control="dialog" ref={dialog} id="social-drawer" className={styles.drawer} aria-labelledby="social-title" onCancel={e=>{e.preventDefault();setOpen(false);}} onClick={e=>{if(e.target===e.currentTarget){const r=e.currentTarget.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)setOpen(false);}}}>
  <header className={styles.header}><h2 id="social-title">Social</h2><button data-bb-control="button" className={styles.iconButton} type="button" aria-label="Close social menu" onClick={()=>setOpen(false)}><LucideIcon name="x" size={24}/></button></header>
  {!authUser?<AccountRequired feature="social" variant="drawer" beforeAccess={()=>setOpen(false)}/>:<>
   <nav className={styles.tabs} aria-label="Social views">{tabs.map(item=><button data-bb-control="button" type="button" key={item.name} aria-pressed={tab===item.name} onClick={()=>{setTab(item.name);if(item.name==="Messages")setPeer(null);}}><LucideIcon name={item.icon} size={17}/><span>{item.name}</span><Badge count={item.name==="Messages"?inbox.unreadCount:item.name==="Requests"?(snapshot.unreadCount+invitations.filter(item=>item.availability==="open").length):0}/></button>)}</nav>
   {(socialError||messageError)&&<div className={styles.warning} role="status"><span>{socialError||messageError}</span><button type="button" className="bb-button" onClick={()=>{void refresh();void refreshInbox();}}>Retry</button></div>}
   {tab==="Brawlers"?<Brawlers query={query} setQuery={setQuery} collapsed={collapsed} setCollapsed={setCollapsed}/>:tab==="Requests"?<Requests/>:current?<Conversation key={current.userId} account={current}/>:<Inbox/>}
  </>}
  <SocialNotifications inDrawer/>
 </dialog>;
}



