"use client";
import {useConfirmation} from "../application/ConfirmationProvider";

import {useEffect,useRef,useState} from "react";
import {LucideIcon} from "../design-system/LucideIcon";
import {useSettingsMenu} from "../application/SettingsMenuProvider";
import {useAppFields} from "../application/AppProvider";
import {trainingAiOpponent} from "../../lib/admin-ai-visibility";
import {useAdministratorAiVisibility,notifyAdministratorAiVisibilityChanged} from "../application/useAdministratorAiVisibility";
import styles from "./GameMenuHud.module.css";
import hudStyles from "./PersistentGameplayHud.module.css";

type AsyncAction=()=>void|Promise<void>;
export function GameMenuHud({completed=false,administrator=false,undoAvailable,onUndo,onConcede,onDownloadLog}:{
  completed?:boolean;administrator?:boolean;undoAvailable:boolean;onUndo:AsyncAction;onConcede:AsyncAction;onDownloadLog?:AsyncAction;
}){
  const confirmAction=useConfirmation();
  const {match,playerId,authUser}=useAppFields(["match","playerId","authUser"]);
  const reveal=useAdministratorAiVisibility(match,playerId);
  const trainingAdmin=Boolean(authUser?.roles?.includes("administrator")&&trainingAiOpponent(match,playerId));
  const [open,setOpen]=useState(false),[busy,setBusy]=useState(false),[downloadingLog,setDownloadingLog]=useState(false),[error,setError]=useState("");
  const trigger=useRef<HTMLButtonElement>(null),drawer=useRef<HTMLDialogElement>(null),closeButton=useRef<HTMLButtonElement>(null);
  const {open:settingsOpen,openSettings}=useSettingsMenu();
  useEffect(()=>{if(settingsOpen)setOpen(false);},[settingsOpen]);
  useEffect(()=>{
    const dialog=drawer.current;if(!open||!dialog)return;
    const previous=document.body.style.overflow;
    document.body.style.overflow="hidden";dialog.showModal();closeButton.current?.focus();
    return()=>{if(dialog.open)dialog.close();document.body.style.overflow=previous;};
  },[open]);
  const close=()=>{setOpen(false);requestAnimationFrame(()=>{if(trigger.current?.isConnected&&!document.querySelector("dialog[open]:modal"))trigger.current.focus();});};
  const action=async(operation:AsyncAction,confirm=false)=>{
    if(busy)return;
    setBusy(true);setError("");
    try{if(confirm&&!await confirmAction({title:"Concede game",consequence:"You will lose this game. The series will continue if another game is required.",confirmLabel:"Concede"}))return;await operation();if(open)close();}
    catch(cause){setError(cause instanceof Error?cause.message:"The match action could not be completed.");}
    finally{setBusy(false);}
  };
  const download=async()=>{
    if(!onDownloadLog||downloadingLog)return;
    setDownloadingLog(true);setError("");
    try{await onDownloadLog();}
    catch(cause){setError(cause instanceof Error?cause.message:"The engine history could not be downloaded.");}
    finally{setDownloadingLog(false);}
  };
  return <>
    <div className={hudStyles.utilityGroup} data-hud-region="upper" aria-label="Match utilities">
      <button type="button" className={hudStyles.utilityButton} title="Undo" aria-label="Undo latest card" disabled={completed||busy||!undoAvailable} onClick={()=>void action(onUndo)}><LucideIcon name="undo-2" size={22}/></button>
    <button ref={trigger} type="button" className={hudStyles.utilityButton} title="Menu" aria-label="Open match menu" aria-expanded={open} aria-haspopup="dialog" aria-controls="game-menu-drawer" onClick={()=>{setError("");setOpen(true);}}>
      <LucideIcon name="menu" size={22}/>
    </button>
    {!open&&error&&<p role="alert" className={hudStyles.utilityError}>{error}</p>}
    </div>
    {open&&<dialog id="game-menu-drawer" data-match-menu="true" ref={drawer} className={styles.drawer} aria-label="Match menu"
      onCancel={event=>{event.preventDefault();if(!busy)close();}}
      onClick={event=>{if(event.target!==event.currentTarget||busy)return;const rect=event.currentTarget.getBoundingClientRect();if(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom)close();}}>
      <header className={styles.header}><h2>Match Menu</h2><button ref={closeButton} type="button" aria-label="Close match menu" disabled={busy} onClick={close}><LucideIcon name="x" size={24}/></button></header>
      <div className={styles.actions}>
        <button type="button" className={styles.row} disabled={busy} onClick={()=>{setOpen(false);openSettings(trigger.current);}}><LucideIcon name="settings"/>Settings</button>
        {trainingAdmin&&<button type="button" className={styles.row} disabled={busy} aria-pressed={reveal} onClick={()=>void action(async()=>{const res=await fetch("/api/admin",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action:"ai-visibility",enabled:!reveal})});if(!res.ok)throw Error("Could not change AI visibility.");notifyAdministratorAiVisibilityChanged(!reveal);})}><LucideIcon name="eye"/>{reveal?"Hide Training AI cards":"Reveal Training AI cards"}</button>}
        {administrator&&onDownloadLog&&<button type="button" className={styles.row} disabled={downloadingLog} onClick={()=>void download()}><LucideIcon name="download"/>{downloadingLog?"Downloading Log…":"Download Log"}</button>}
      </div>
      {!completed&&<div className={styles.danger}><button type="button" className={styles.row} data-danger="true" disabled={busy} onClick={()=>void action(onConcede,true)}><LucideIcon name="log-out"/>{busy?"Working…":"Concede"}</button></div>}
      {error&&<p role="alert" className={styles.error}>{error}</p>}
    </dialog>}
  </>;
}
