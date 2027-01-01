"use client";
import {useEffect,useRef,useState} from "react";
import {useAppFields} from "../application/AppProvider";
import {LucideIcon,type LucideIconName} from "../design-system/LucideIcon";
import {MAX_VISIBLE_SOCIAL_NOTIFICATIONS,SOCIAL_NOTIFICATION_DURATION,notificationText,type SocialNotification} from "../../lib/social-notifications";
import {useSocial} from "./SocialProvider";
import styles from "./SocialNotifications.module.css";

const icons:Record<SocialNotification["kind"],LucideIconName>={message:"message-square",friend:"users",invite:"swords"};

function NotificationCard({item,dismiss,activate}:{item:SocialNotification;dismiss():void;activate():void}){
 const [hovered,setHovered]=useState(false),[focused,setFocused]=useState(false);
 const [closing,setClosing]=useState(false);
 const remaining=useRef(SOCIAL_NOTIFICATION_DURATION),revision=useRef(item.revision);
 const onDismiss=useRef(dismiss);onDismiss.current=dismiss;
 useEffect(()=>{
  if(revision.current!==item.revision){remaining.current=SOCIAL_NOTIFICATION_DURATION;revision.current=item.revision;setClosing(false);}
  if(hovered||focused||closing)return;
  const started=performance.now(),timer=window.setTimeout(()=>setClosing(true),remaining.current);
  return()=>{window.clearTimeout(timer);remaining.current=Math.max(0,remaining.current-(performance.now()-started));};
 },[hovered,focused,item.revision,closing]);
 useEffect(()=>{if(!closing)return;const timer=window.setTimeout(()=>onDismiss.current(),180);return()=>window.clearTimeout(timer);},[closing,item.revision]);
 const {title,detail}=notificationText(item);
 return <article className={styles.card} data-kind={item.kind} data-closing={closing||undefined}
   onPointerEnter={event=>{if(event.pointerType!=="touch")setHovered(true);}} onPointerLeave={()=>setHovered(false)}
   onFocusCapture={()=>setFocused(true)} onBlurCapture={event=>{if(!event.currentTarget.contains(event.relatedTarget as Node|null))setFocused(false);}}>
  <button type="button" className={styles.activate} onClick={activate} aria-label={title+" from "+item.sender+". Open Social."}>
   <span className={styles.icon}><LucideIcon name={icons[item.kind]} size={23}/></span>
   <span className={styles.content}><span className={styles.title}>{title}</span><strong>{item.sender}</strong><span className={styles.detail}>{detail}</span></span>
  </button>
  <button className={styles.dismiss} type="button" aria-label={"Dismiss "+title.toLowerCase()+" from "+item.sender} onClick={()=>setClosing(true)}><LucideIcon name="x" size={16}/></button>
 </article>;
}
export function SocialNotifications({inDrawer=false}:{inDrawer?:boolean}){
 const {notifications,dismissNotification,openNotification,open}=useSocial();
 const {settings}=useAppFields(["settings"]);
 if(open!==inDrawer)return null;
 return <section className={styles.stack} data-drawer={inDrawer||undefined} data-reduced-motion={settings.reducedMotion||undefined} aria-label="Social notifications">
  <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">{notifications.slice(0,MAX_VISIBLE_SOCIAL_NOTIFICATIONS).map(item=>notificationText(item).title+" from "+item.sender).join(". ")}</div>
  {notifications.slice(0,MAX_VISIBLE_SOCIAL_NOTIFICATIONS).map(item=><NotificationCard key={item.id} item={item} dismiss={()=>dismissNotification(item.id)} activate={()=>openNotification(item)}/>)}
 </section>;
}
