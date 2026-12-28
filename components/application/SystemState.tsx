"use client";
import {useEffect,useRef,type ReactNode} from "react";
import {LucideIcon,type LucideIconName} from "../design-system/LucideIcon";
import {StateLayout,type StateVariant} from "./StateLayout";
import styles from "./SystemState.module.css";

export type SystemStateTone="offline"|"error"|"empty"|"version"|"notFound"|"denied";
const ICONS:Record<SystemStateTone,LucideIconName>={offline:"circle-alert",error:"circle-alert",empty:"files",version:"refresh-cw",notFound:"file-text",denied:"lock"};
export function SystemState({tone,title,description,actions,variant="page",role,icon,children}:{tone:SystemStateTone;title:string;description?:ReactNode;actions?:ReactNode;variant?:StateVariant;role?:"alert"|"status";icon?:LucideIconName;children?:ReactNode}){
  return <StateLayout data-ui="system-state" data-tone={tone} variant={variant} visual={<LucideIcon name={icon??ICONS[tone]} size={variant==="section"?28:48}/>} title={title} description={description} actions={actions} heading={variant==="section"?"h2":"h1"} role={role??(["error","version","denied"].includes(tone)?"alert":"status")}>{children}</StateLayout>;
}

export function VersionMismatchScreen({onRefresh}:{onRefresh:()=>void}){
  const dialogRef=useRef<HTMLDialogElement>(null),refreshRef=useRef<HTMLButtonElement>(null);
  useEffect(()=>{
    const dialog=dialogRef.current;if(!dialog)return;
    dialog.showModal();refreshRef.current?.focus();
    return()=>{if(dialog.open)dialog.close();};
  },[]);
  return <dialog data-bb-control="dialog" ref={dialogRef} className={styles.blockingLayer} aria-label="Update required" onCancel={event=>event.preventDefault()}><SystemState tone="version" title="Update required" description="A newer version of the website is available." actions={<button ref={refreshRef} type="button" className="bb-button bb-button--primary" onClick={onRefresh}>Refresh</button>}/></dialog>;
}
