"use client";
import {useEffect,useId,useRef,type ReactNode} from "react";
import {LucideIcon} from "../design-system/LucideIcon";
import styles from "../application/AccountAccessModal.module.css";
import layout from "./AdminScreen.module.css";

/** Native, focus-trapping modal with the existing account dialog's responsive styling. */
export function AdminModal({title,onClose,children,busy=false,wide=false,className="",contentClassName=""}:{title:string;onClose:()=>void;children:ReactNode;busy?:boolean;wide?:boolean;className?:string;contentClassName?:string}){
  const ref=useRef<HTMLDialogElement>(null);
  const titleRef=useRef<HTMLHeadingElement>(null);
  const id=useId();
  useEffect(()=>{
    const dialog=ref.current;
    if(!dialog)return;
    const origin=document.activeElement instanceof HTMLElement?document.activeElement:null;
    const overflow=document.body.style.overflow;
    document.body.style.overflow="hidden";
    dialog.showModal();
    titleRef.current?.focus();
    return ()=>{
      if(dialog.open)dialog.close();
      document.body.style.overflow=overflow;
      if(origin?.isConnected)origin.focus();
    };
  },[]);
  return <dialog data-bb-control="dialog" ref={ref} className={`${styles.dialog} ${wide?layout.wideDialog:""} ${className}`} aria-labelledby={id} onCancel={e=>{e.preventDefault();if(!busy)onClose();}}>
    <header className={styles.header}><h2 id={id} ref={titleRef} tabIndex={-1}>{title}</h2><button data-bb-control="button" className={styles.iconButton} type="button" aria-label="Close dialog" disabled={busy} onClick={onClose}><LucideIcon name="x" size={24}/></button></header>
    <div className={`${styles.content} ${contentClassName}`} aria-busy={busy}>{children}</div>
  </dialog>;
}
