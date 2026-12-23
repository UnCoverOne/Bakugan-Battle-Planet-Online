"use client";
import { AI_IDENTITY } from "../../lib/ai-identity";
import {useConfirmation} from "../application/ConfirmationProvider";
import {useLayoutEffect,useRef,useState} from "react";
import {LucideIcon} from "../design-system/LucideIcon";
import {useSettingsMenu} from "../application/SettingsMenuProvider";
import {useAppFields} from "../application/AppProvider";
import {trainingAiOpponent} from "../../lib/admin-ai-visibility";
import {useAdministratorAiVisibility,notifyAdministratorAiVisibilityChanged} from "../application/useAdministratorAiVisibility";
import {useShortcutPreferences,setShortcutPreferences,shortcutReference,useShortcutUiVisible} from "./useGameplayShortcuts";
import styles from "./GameMenuHud.module.css";
import hudStyles from "./PersistentGameplayHud.module.css";

type AsyncAction=()=>void|Promise<void>;
export function GameMenuHud({completed=false,administrator=false,undoAvailable,onUndo,onConcede,onReturnToLobby,onDownloadLog}:{
  completed?:boolean;administrator?:boolean;undoAvailable:boolean;onUndo:AsyncAction;onConcede:AsyncAction;onReturnToLobby?:AsyncAction;onDownloadLog?:AsyncAction;
}){
  const preferences=useShortcutPreferences();
  const shortcutUiVisible=useShortcutUiVisible();
  const [reference,setReference]=useState(false);
  const confirmAction=useConfirmation();
  const {match,playerId,authUser}=useAppFields(["match","playerId","authUser"]);
  const reveal=useAdministratorAiVisibility(match,playerId);
  const trainingAdmin=Boolean(authUser?.roles?.includes("administrator")&&trainingAiOpponent(match,playerId));
  const canDownload=administrator&&Boolean(onDownloadLog);
  const [open,setOpen]=useState(false),[busy,setBusy]=useState(false),[downloadingLog,setDownloadingLog]=useState(false),[error,setError]=useState("");
  const actionPending=useRef(false),downloadPending=useRef(false),completedRef=useRef(completed);
  completedRef.current=completed;
  const trigger=useRef<HTMLButtonElement>(null),drawer=useRef<HTMLDialogElement>(null),closeButton=useRef<HTMLButtonElement>(null),concedeButton=useRef<HTMLButtonElement>(null);
  const {open:settingsOpen,openSettings}=useSettingsMenu();
  useLayoutEffect(()=>{if(settingsOpen||completed)setOpen(false);},[settingsOpen,completed]);
  useLayoutEffect(()=>{
    const dialog=drawer.current;if(!open||!dialog)return;
    const previous=document.body.style.overflow;
    document.body.style.overflow="hidden";dialog.showModal();closeButton.current?.focus();
    return()=>{if(dialog.open)dialog.close();document.body.style.overflow=previous;};
  },[open]);
  const close=()=>{setOpen(false);requestAnimationFrame(()=>{if(trigger.current?.isConnected&&!document.querySelector("dialog[open]:modal"))trigger.current.focus();});};
  const action=async(operation:AsyncAction,{confirm=false,keepOpen=false}={})=>{
    if(actionPending.current)return;
    actionPending.current=true;setBusy(true);setError("");
    try{
      if(confirm){
        const accepted=await confirmAction({title:"Concede game",consequence:"You will lose this game. The series will continue if another game is required.",confirmLabel:"Concede"});
        if(!accepted||completedRef.current){
          requestAnimationFrame(()=>{if(drawer.current?.open){const target=concedeButton.current??closeButton.current;target?.focus();}});
          return;
        }
      }
      await operation();
      if(open&&!keepOpen)close();
    }
    catch(cause){setError(cause instanceof Error?cause.message:"The match action could not be completed.");}
    finally{actionPending.current=false;setBusy(false);}
  };
  const download=async()=>{
    if(!onDownloadLog||downloadPending.current||actionPending.current)return;
    downloadPending.current=true;setDownloadingLog(true);setError("");
    try{await onDownloadLog();}
    catch(cause){setError(cause instanceof Error?cause.message:"The engine history could not be downloaded.");}
    finally{downloadPending.current=false;setDownloadingLog(false);}
  };
  return <>
    <div className={hudStyles.utilityGroup} data-hud-region="upper" aria-label="Match utilities">
      <button type="button" className={hudStyles.utilityButton} data-game-shortcut="z" title={shortcutUiVisible&&preferences.enabled&&preferences.hints?"Undo (Z)":"Undo"} aria-label="Undo latest card" disabled={completed||busy||!undoAvailable} onClick={()=>void action(onUndo)}><LucideIcon name="undo-2" size={22}/></button>
      <button ref={trigger} type="button" className={hudStyles.utilityButton} data-game-menu-trigger title="Menu" aria-label="Open match menu" aria-expanded={open} aria-haspopup="dialog" aria-controls="game-menu-drawer" onClick={()=>{setError("");setOpen(true);}}>
        <LucideIcon name="menu" size={22}/>
      </button>
      {shortcutUiVisible&&<button type="button" className={hudStyles.utilityButton} title="Keyboard shortcuts" aria-label="Keyboard shortcuts" data-game-shortcut="?" onClick={()=>{setReference(true);setOpen(true);}}>?</button>}
      {!open&&error&&<p role="alert" className={hudStyles.utilityError}>{error}</p>}
    </div>
    {open&&<dialog id="game-menu-drawer" data-match-menu="true" ref={drawer} className={styles.drawer} aria-labelledby="match-menu-title"
      onCancel={event=>{event.preventDefault();if(!actionPending.current)close();}}
      onClick={event=>{if(event.target!==event.currentTarget||actionPending.current)return;const rect=event.currentTarget.getBoundingClientRect();if(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom)close();}}>
      <header className={styles.header}>
        <h2 id="match-menu-title">Match Menu</h2>
        <button ref={closeButton} type="button" aria-label="Close match menu" disabled={busy} onClick={close}><LucideIcon name="x" size={24}/></button>
      </header>
      <div className={styles.content}>
        <div className={styles.group} role="group" aria-label="Gameplay">
          <button type="button" className={styles.row} disabled={busy} onClick={close}><LucideIcon name="play"/>{completed?"Close Menu":"Resume Match"}</button>
          {!completed&&<button type="button" className={styles.row} disabled={busy||!onReturnToLobby} onClick={()=>{if(onReturnToLobby)void action(onReturnToLobby);}}><LucideIcon name="arrow-left"/>Return to Lobby</button>}
          {!completed&&<button ref={concedeButton} type="button" className={styles.row} data-danger="true" disabled={busy} onClick={()=>void action(onConcede,{confirm:true})}><LucideIcon name="flag"/>{busy?"Working…":"Concede"}</button>}
        </div>
        {(trainingAdmin||canDownload)&&<div className={styles.group} role="group" aria-label="Administration">
          {trainingAdmin&&<button type="button" className={styles.row} disabled={busy} aria-pressed={reveal} onClick={()=>void action(async()=>{const res=await fetch("/api/admin",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action:"ai-visibility",enabled:!reveal})});if(!res.ok)throw Error("Could not change AI visibility.");notifyAdministratorAiVisibilityChanged(!reveal);},{keepOpen:true})}><LucideIcon name={reveal?"eye-off":"eye"}/>{reveal?`Hide ${AI_IDENTITY.name} cards`:`Reveal ${AI_IDENTITY.name} cards`}</button>}
          {canDownload&&<button type="button" className={styles.row} disabled={busy||downloadingLog} onClick={()=>void download()}><LucideIcon name="download"/>{downloadingLog?"Downloading Log…":"Download Log"}</button>}
        </div>}
      </div>
      {error&&<p role="alert" className={styles.error}>{error}</p>}
      {shortcutUiVisible&&<div className={styles.group} role="group" aria-label="Keyboard shortcuts">
        <label><input type="checkbox" checked={preferences.enabled} onChange={event=>setShortcutPreferences({...preferences,enabled:event.target.checked})}/> Enable gameplay shortcuts</label>
        <label><input type="checkbox" checked={preferences.hints} onChange={event=>setShortcutPreferences({...preferences,hints:event.target.checked})}/> Show shortcut hints</label>
        <button type="button" className={styles.row} aria-expanded={reference} onClick={()=>setReference(!reference)}>Keyboard shortcuts</button>
        {reference&&<dl>{shortcutReference.map(([key,label])=><div key={key}><dt><kbd>{key}</kbd></dt><dd>{label}</dd></div>)}</dl>}
      </div>}
      <footer className={styles.settings}>
        <button type="button" className={styles.row} disabled={busy} onClick={()=>{setOpen(false);openSettings(trigger.current);}}><LucideIcon name="settings"/>Settings</button>
      </footer>
    </dialog>}
  </>;
}
