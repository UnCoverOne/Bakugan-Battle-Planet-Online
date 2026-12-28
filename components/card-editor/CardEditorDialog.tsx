"use client";
import {useEffect,useId,useRef,type ReactNode} from "react";
import {LucideIcon} from "../design-system/LucideIcon";
import styles from "../routes/AdministratorCardManagement.module.css";

/** Editor-specific shell; the content owns its fixed header and action bar. */
export function CardEditorDialog({title,children,onClose,busy=false}:{title:string;children:ReactNode;onClose:()=>void;busy?:boolean}){
  const dialog=useRef<HTMLDialogElement>(null),heading=useRef<HTMLHeadingElement>(null),id=useId();
  useEffect(()=>{
    const node=dialog.current;if(!node)return;
    const origin=document.activeElement instanceof HTMLElement?document.activeElement:null;
    const overflow=document.body.style.overflow;
    document.body.style.overflow="hidden";node.showModal();heading.current?.focus();
    return()=>{if(node.open)node.close();document.body.style.overflow=overflow;if(origin?.isConnected)origin.focus();};
  },[]);
  return <dialog data-bb-control="dialog" ref={dialog} className={styles.dialog} aria-labelledby={id} onCancel={event=>{event.preventDefault();if(!busy)onClose();}}>
    <header className={styles.dialogHeader}><button type="button" className={"bb-button bb-button--quiet bb-button--icon "+styles.iconButton} aria-label="Back to card inspector" disabled={busy} onClick={onClose}><LucideIcon name="arrow-left"/></button><h2 id={id} ref={heading} tabIndex={-1}>{title}</h2><button type="button" className={"bb-button bb-button--quiet bb-button--icon "+styles.iconButton} aria-label="Close dialog" disabled={busy} onClick={onClose}><LucideIcon name="x"/></button></header>
    {children}
  </dialog>;
}
