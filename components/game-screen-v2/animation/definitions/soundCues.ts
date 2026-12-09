import type {SoundName} from "../../../application/audio/soundLibrary";
import type {CardMovement} from "../events/cardMovement";
import type {CorePlacementMovement} from "../../corePlacementMovements";
import type {PresentationTransition} from "../events/presentationEvents";
export function cardMovementSound(movement:CardMovement):SoundName|null{
 if(movement.kind==="rotation")return movement.charged?"charge":null;
 if(movement.kind==="damage-reveal"||movement.from.zone==="deck"&&movement.to.zone==="discard")return "damage";
 if(movement.to.zone==="energy")return "energize";
 if(movement.to.zone==="evo")return "evolve";
 if(movement.to.zone==="hand")return "draw";
 if(movement.to.zone==="discard")return "discard";
 if(["batch","hero","gear"].includes(movement.to.zone))return "card";
 return null;
}
export function coreMovementSound(movement:CorePlacementMovement):SoundName{return movement.kind==="place"?"core":"core-return";}
/** Only facts without an owning motion definition (and reduced-motion static
 * card/Core updates) sound here. No second sequence clock or log-text parser. */
export function semanticImmediateCues(transition:PresentationTransition,reduced:boolean,viewerId?:string):SoundName[]{
 if(transition.continuity!=="adjacent")return [];
 const events=transition.events,has=(kind:typeof events[number]["kind"])=>events.some(event=>event.kind===kind);
 const sounds=new Set<SoundName>();
 if(has("alternate-win"))return []; // signature owns the terminal sound
 for(const event of events){
   switch(event.kind){
     case "card-movement":if(reduced){const sound=cardMovementSound(event.payload.movement);if(sound)sounds.add(sound);}break;
     case "core-movement":if(reduced)sounds.add(coreMovementSound(event.payload.movement));break;
     case "core-attachment":if(!has("roll-resolved")&&!has("core-movement"))sounds.add("core");break;
     case "damage-changed":if(event.payload.remaining<event.payload.previous&&!has("damage-revealed")&&!has("armor-applied")&&!events.some(e=>e.kind==="card-movement"&&cardMovementSound(e.payload.movement)==="damage"))sounds.add("damage");break;
     case "damage-revealed":if(!events.some(e=>e.kind==="card-movement"&&cardMovementSound(e.payload.movement)==="damage"))sounds.add("damage");break;
     case "batch-added":if(event.payload.public&&(!event.payload.physical||!has("card-movement")))sounds.add("card");break;
     case "bakugan-fusion":if(event.payload.fused&&!has("card-movement"))sounds.add("evolve");break;
     case "brawl-victor":if(!has("tie-break")&&!has("roll-resolved"))sounds.add("tie-victor");break;
     case "priority-changed":sounds.add("priority");break;
     case "decision-changed":if(event.payload.currentId)sounds.add("decision");break;
     case "chat":sounds.add("chat");break;
     case "game-ended":{
       if(event.payload.outcome==="draw")return ["draw-game"];
       if(event.payload.outcome==="winner")return [viewerId&&event.payload.winnerId!==viewerId?"defeat":"victory"];
       return [];
     }
   }
 }
 if(sounds.size>1)sounds.delete("priority");
 if(sounds.has("decision"))sounds.delete("chat");
 return [...sounds].slice(0,3);
}
