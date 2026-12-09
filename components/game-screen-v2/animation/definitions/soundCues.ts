import type {PresentationEvent,PresentationTransition} from "../events/presentationEvents";
export type SoundName="draw"|"card"|"core"|"roll"|"damage"|"priority"|"victory"|"chat";
function soundFor(event:PresentationEvent):SoundName|null{
  switch(event.kind){
    case "card-movement":{
      const {movement}=event.payload;
      if(movement.kind==="rotation")return null;
      if(movement.kind==="damage-reveal")return "damage";
      if(movement.from.zone==="deck"&&movement.to.zone==="hand")return "draw";
      return ["energy","batch","hero","evo","gear"].includes(movement.to.zone)?"card":null;
    }
    case "core-movement":case "core-attachment":return "core";
    case "roll-resolved":return "roll";
    case "damage-changed":case "damage-revealed":case "armor-applied":return "damage";
    case "batch-added":return event.payload.public?"card":null;
    case "priority-changed":return "priority";
    case "game-ended":return "victory";
    case "chat":return "chat";
    default:return null;
  }
}
/** Existing tone palette, selected from semantic events instead of log text.
 * Simultaneous events share one cue per category; terminal victory takes priority. */
export function semanticSoundCues(transition:PresentationTransition):SoundName[]{
  if(transition.continuity!=="adjacent")return [];
  const cues=new Set<SoundName>();
  const alternate=transition.events.some(event=>event.kind==="alternate-win");
  for(const event of transition.events){
    const sound=soundFor(event);
    if(sound&&!(alternate&&sound==="victory"))cues.add(sound);
  }
  if([...cues].some(cue=>cue!=="priority"&&cue!=="chat"))cues.delete("priority");
  const ordered:SoundName[]=[...cues].filter(cue=>cue!=="victory");
  if(cues.has("victory"))ordered.push("victory");
  return ordered.slice(-3);
}
