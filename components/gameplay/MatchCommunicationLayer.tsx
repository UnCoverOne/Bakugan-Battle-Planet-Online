"use client";
import { aiIdentityText, isTrainingBot } from "../../lib/ai-identity";
import {usePanelPresence} from "./animation/usePanelPresence";
import {LucideIcon} from "../design-system/LucideIcon";
import {useLobbySession} from "../application/LobbySessionProvider";
import {useLobbyChat} from "../application/LobbyChatProvider";
import {LobbyChatPanel} from "../application/LobbyChatPanel";
import {useEffect,useLayoutEffect,useMemo,useRef,useState} from "react";
import {cardTimelineEntries,detailedEventText,eventLogEntries} from "../../lib/chat";
import {CardToken} from "../cards/CardToken";
import {useMatchSelector} from "./matchStore";
import {eventLogFilter,type EventLogFilter} from "../../lib/settings-preferences";
import {GameplayUtilityWindow} from "./GameplayUtilityWindow";
import styles from "./MatchCommunicationLayer.module.css";
import hudStyles from "./PersistentGameplayHud.module.css";

const NARROW="(max-width: 1099px)";
export function MatchCommunicationLayer(){
  const lobby=useLobbySession(),chat=useLobbyChat();
  const training=lobby.recovery?.lobby?.mode==="training";
  const communication=useMatchSelector(state=>({active:state.route==="match",match:state.match,playerId:state.playerId}));
  const preferred=useMatchSelector(state=>eventLogFilter(state.settings.logDetail));
  const [view,setView]=useState<EventLogFilter>(preferred);
  const [eventOpen,setEventOpen]=useState(false),[chatOpen,setChatOpen]=useState(false);
  const showLog=usePanelPresence(eventOpen,"utility:log");
  const showChat=usePanelPresence(chatOpen,"utility:chat");
  const [lastOpened,setLastOpened]=useState<"event"|"chat">("event");
  const [narrow,setNarrow]=useState(false);
  const scroll=useRef<HTMLDivElement|null>(null);
  const positions=useRef<Record<EventLogFilter,{top:number;pinned:boolean}>>({cards:{top:0,pinned:true},all:{top:0,pinned:true}});
  const [atEnd,setAtEnd]=useState(true);
  useEffect(()=>setView(preferred),[preferred]);
  useEffect(()=>{const media=matchMedia(NARROW);const sync=()=>setNarrow(media.matches);sync();media.addEventListener("change",sync);return()=>media.removeEventListener("change",sync);},[]);
  useEffect(()=>{if(narrow&&eventOpen&&chatOpen){if(lastOpened==="chat")setEventOpen(false);else setChatOpen(false);}},[narrow,eventOpen,chatOpen,lastOpened]);
  useEffect(()=>{if(!eventOpen&&!chatOpen)return;const escape=(e:KeyboardEvent)=>{if(e.key!=="Escape"||document.querySelector("dialog[open]:modal,[role=dialog][aria-modal=true]"))return;e.preventDefault();if(lastOpened==="chat"&&chatOpen)setChatOpen(false);else if(eventOpen)setEventOpen(false);else setChatOpen(false);};document.addEventListener("keydown",escape);return()=>document.removeEventListener("keydown",escape);},[eventOpen,chatOpen,lastOpened]);
  const events=useMemo(()=>eventLogEntries(communication.match),[communication.match]);
  const cards=useMemo(()=>cardTimelineEntries(communication.match),[communication.match]);
  const actorId=communication.playerId??communication.match?.players[0]?.id;
  const aiPresent=Boolean(communication.match?.players.some(p=>isTrainingBot(p.id)));
  useLayoutEffect(()=>{const el=scroll.current;if(!eventOpen||!el)return;const pos=positions.current[view];el.scrollTop=pos.pinned?el.scrollHeight:pos.top;setAtEnd(pos.pinned);},[eventOpen,view,cards.length,events.length]);
  const onScroll=()=>{const el=scroll.current;if(!el)return;const pinned=el.scrollHeight-el.scrollTop-el.clientHeight<=20;positions.current[view]={pinned,top:el.scrollTop};setAtEnd(pinned);};
  const jump=()=>{if(scroll.current)scroll.current.scrollTop=scroll.current.scrollHeight;positions.current[view].pinned=true;setAtEnd(true);};
  if(!communication.active||!communication.match||!actorId)return null;
  return <>
    <div className={hudStyles.utilityGroup} data-hud-region="lower" aria-label="Match communication controls">
      <button type="button" className={hudStyles.utilityButton} data-game-shortcut="l" title="Event Log (L)" aria-label={eventOpen?"Close Event Log":"Open Event Log"} aria-controls="match-event-log-panel" aria-expanded={eventOpen} onClick={()=>{setLastOpened("event");setEventOpen(!eventOpen);if(!eventOpen&&narrow)setChatOpen(false);}}><LucideIcon name="list" size={22}/></button>
      <button type="button" className={hudStyles.utilityButton} data-game-shortcut="c" title="Chat (C)" aria-label={chatOpen?"Close Chat":"Open Chat"} aria-controls="match-chat-panel" aria-expanded={chatOpen} onClick={()=>{setLastOpened("chat");setChatOpen(!chatOpen);if(!chatOpen&&narrow)setEventOpen(false);}}><LucideIcon name="message-square" size={22}/>{chat.unread>0&&<span data-chat-unread className={styles.chatUnread} aria-hidden="true"/>}</button>
    </div>
    {showLog&&<GameplayUtilityWindow closing={!eventOpen} key={view} id="match-event-log-panel" title="Event Log" side="left" storageKey={"event-"+view} defaultWidth={view==="cards"?112:320} minWidth={view==="cards"?104:260} onClose={()=>setEventOpen(false)}>
      <nav className={styles.eventFilters} aria-label="Event Log view">{(["cards","all"] as const).map(mode=><button type="button" key={mode} aria-pressed={view===mode} onClick={()=>setView(mode)}>{mode==="cards"?"Default":"Detailed"}</button>)}</nav>
      <div key={view} data-log-view={view} className={view==="cards"?styles.cardEntries:styles.eventEntries} ref={scroll} onScroll={onScroll} aria-label={view==="cards"?"Card timeline":"Detailed match history"}>
        {view==="cards"?(cards.length?cards.map((entry,index)=><div className={styles.timelineItem} key={entry.id}>{entry.turn!=null&&entry.turn!==cards[index-1]?.turn&&<div className={styles.turn}>Turn {entry.turn}</div>}<button type="button" className={styles.cardEvent} data-zone-kind="event-log" data-log-id={entry.id} data-card-id={entry.card.id} data-card-catalog-id={entry.card.catalogId} data-local={entry.playerId===actorId?"true":"false"} key={entry.id} aria-label={(entry.playerId===actorId?"Your ":"Opponent's ")+(entry.card.displayName||entry.card.name)}><CardToken card={entry.card}/></button></div>):<p className={styles.emptyState}>No cards played</p>):(events.length?events.map((entry,index)=><div key={entry.id}>{entry.turn!=null&&entry.turn!==events[index-1]?.turn&&<div className={styles.turn}>Turn {entry.turn}</div>}<p className={styles.eventEntry}>{aiIdentityText(detailedEventText(entry),aiPresent)}</p></div>):<p className={styles.emptyState}>No match events</p>)}
      </div>
      {!atEnd&&<button type="button" className={styles.jump} onClick={jump} aria-label="Jump to latest event"><LucideIcon name="arrow-down" size={16}/></button>}
    </GameplayUtilityWindow>}
    {showChat&&<GameplayUtilityWindow closing={!chatOpen} id="match-chat-panel" title="Chat" side="right" storageKey="chat" defaultWidth={320} minWidth={260} onClose={()=>setChatOpen(false)}><div className={styles.chatBox} data-chat-box="true"><LobbyChatPanel training={training} gameplay showHeader={false}/></div></GameplayUtilityWindow>}
  </>;
}
