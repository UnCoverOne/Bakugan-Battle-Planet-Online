"use client";
import type {ReactNode} from "react";
import {LucideIcon,type LucideIconName} from "../design-system/LucideIcon";
import {StateLayout,type StateVariant} from "./StateLayout";
import {LoadingScreen} from "./LoadingScreen";
import styles from "./SystemState.module.css";

export type SystemStateTone="loading"|"offline"|"error"|"empty"|"version"|"conflict"|"notFound"|"denied";
const ICONS:Record<Exclude<SystemStateTone,"loading">,LucideIconName>={offline:"circle-alert",error:"circle-alert",empty:"files",version:"refresh-cw",conflict:"users",notFound:"file-text",denied:"lock"};
export function SystemState({tone,title,description,message,actions,compact=false,variant,role,icon,children}:{tone:SystemStateTone;title:string;description?:ReactNode;message?:string;actions?:ReactNode;compact?:boolean;variant?:StateVariant;role?:"alert"|"status";icon?:LucideIconName;children?:ReactNode;eyebrow?:string}){
  const layout=variant??(compact?"section":"page");
  // Compatibility for any remaining callers; waiting uses the single indicator.
  if(tone==="loading")return <LoadingScreen variant={layout} label={title} actions={actions}/>;
  return <StateLayout data-ui="system-state" data-tone={tone} variant={layout} visual={<LucideIcon name={icon??ICONS[tone]} size={layout==="section"?28:48}/>} title={title} description={description??message} actions={actions} heading={layout==="section"?"h2":"h1"} role={role??(tone==="error"||tone==="version"?"alert":"status")}>{children}</StateLayout>;
}
export {ConfirmationDialog} from "./ConfirmationDialog";

export function VersionMismatchScreen({onRefresh}:{onRefresh:()=>void}){
  return <div className={styles.blockingLayer}><SystemState tone="version" title="Update required" description="A newer version of the website is available." actions={<button type="button" className="bb-button bb-button--primary" onClick={onRefresh}>Refresh</button>}/></div>;
}
