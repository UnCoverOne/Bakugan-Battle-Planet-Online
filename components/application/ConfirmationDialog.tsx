"use client";
import {useEffect,useId,useRef} from "react";
import {LucideIcon} from "../design-system/LucideIcon";
import {LoadingIndicator} from "./LoadingIndicator";
import styles from "./ConfirmationDialog.module.css";

export type ConfirmationOptions={title:string;objectName?:string;consequence:string;confirmLabel:string;danger?:boolean};
type Props=ConfirmationOptions&{onCancel:()=>void;onConfirm:()=>void;busy?:boolean};
export function ConfirmationDialog({title,objectName,consequence,confirmLabel,danger=true,onCancel,onConfirm,busy=false}:Props){
  const ref=useRef<HTMLDialogElement>(null),cancelRef=useRef<HTMLButtonElement>(null);
  const titleId=useId(),descriptionId=useId();
  useEffect(()=>{
    const dialog=ref.current,origin=document.activeElement instanceof HTMLElement?document.activeElement:null;
    if(!dialog)return;
    dialog.showModal();cancelRef.current?.focus();
    return()=>{if(dialog.open)dialog.close();requestAnimationFrame(()=>{if(origin?.isConnected&&(!document.querySelector("dialog[open]:modal")||origin.closest("dialog[open]")))origin.focus();});};
  },[]);
  return <dialog data-bb-control="dialog" ref={ref} className={styles.dialog} aria-labelledby={titleId} aria-describedby={descriptionId} onCancel={e=>{e.preventDefault();if(!busy)onCancel();}} onClick={e=>{if(e.target===e.currentTarget&&!busy){const bounds=e.currentTarget.getBoundingClientRect();if(e.clientX<bounds.left||e.clientX>bounds.right||e.clientY<bounds.top||e.clientY>bounds.bottom)onCancel();}}}>
    <header className={styles.header}><h2 id={titleId}>{title}</h2><button className="bb-button bb-button--quiet" type="button" aria-label="Close confirmation" disabled={busy} onClick={onCancel}><LucideIcon name="x" size={22}/></button></header>
    {objectName&&<strong>{objectName}</strong>}
    <p id={descriptionId}>{consequence}</p>
    <div className={styles.actions}><button ref={cancelRef} className="bb-button bb-button--quiet" type="button" disabled={busy} onClick={onCancel}>Cancel</button><button className={"bb-button "+(danger?"bb-button--danger":"bb-button--primary")} type="button" disabled={busy} onClick={onConfirm}>{busy&&<LoadingIndicator size="sm" tone="inherit"/>}{busy?"Working…":confirmLabel}</button></div>
  </dialog>;
}
