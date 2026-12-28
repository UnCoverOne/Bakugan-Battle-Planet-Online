"use client";

import { useEffect, useId, useRef, useState } from "react";
import { LucideIcon } from "../design-system/LucideIcon";
import styles from "./AccountAccessModal.module.css";

export function RecoveryCodeContent({code,onAcknowledge,reset=false}:{code:string;onAcknowledge:()=>void;reset?:boolean}) {
  const [notice,setNotice] = useState("");
  const copy = async () => {
    try { await navigator.clipboard.writeText(code); setNotice("Recovery code copied."); }
    catch { setNotice("Copy the code manually before continuing."); }
  };
  return <div className={styles.codeContent}>
    <div className={styles.codeIntro}>
      <LucideIcon name="key-round" size={40}/>
      <strong>{reset ? "Your password has been reset." : "Keep this code somewhere safe."}</strong>
      <p>Use this code to reset your password if you lose access to your account.</p>
    </div>
    <code className={styles.recoveryCode}>{code}</code>
    <button className="bb-button" type="button" onClick={()=>void copy()}><LucideIcon name="copy" size={18}/> Copy Recovery Code</button>
    <p className={styles.help}>This code will not be displayed again after you continue. Store it privately, preferably in a password manager. It remains valid until replaced.</p>
    {notice && <p className={styles.notice} role="status">{notice}</p>}
    <button className="bb-button bb-button--primary" type="button" onClick={onAcknowledge}>I Have Saved It</button>
  </div>;
}

/** Registration can replace the app shell while loading cloud data. This modal
 * lives outside that shell, so the one-time secret survives the handoff. */
export function RecoveryCodeDialog({code,onAcknowledge}:{code:string;onAcknowledge:()=>void}) {
  const ref = useRef<HTMLDialogElement>(null), heading = useRef<HTMLHeadingElement>(null);
  const titleId = useId();
  useEffect(()=>{
    const dialog=ref.current;
    if(!dialog)return;
    const previous=document.body.style.overflow;
    document.body.style.overflow="hidden";
    dialog.showModal();
    heading.current?.focus();
    return()=>{if(dialog.open)dialog.close();document.body.style.overflow=previous;};
  },[]);
  return <dialog data-bb-control="dialog" ref={ref} className={styles.dialog} data-account-recovery aria-labelledby={titleId} onCancel={event=>event.preventDefault()}>
    <header className={styles.header}><h2 id={titleId} ref={heading} tabIndex={-1}>Save Recovery Code</h2></header>
    <div className={styles.content}><RecoveryCodeContent code={code} onAcknowledge={onAcknowledge}/></div>
  </dialog>;
}
