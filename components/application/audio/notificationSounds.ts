import type {SoundName} from "./soundLibrary";
export type NotificationKind="message"|"friend"|"invite";
/** Local sample URLs only; null uses the matching original procedural fallback. */
export const NOTIFICATION_SOUNDS:Record<NotificationKind,{fallback:SoundName;sample:string|null}>={
 message:{fallback:"social-message",sample:null},
 friend:{fallback:"social-friend",sample:null},
 invite:{fallback:"social-invite",sample:null},
};
