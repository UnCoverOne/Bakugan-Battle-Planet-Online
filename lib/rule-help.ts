import {MATCH_RECONNECT_GRACE_SECONDS} from "./match-constants";

export const RULE_ENTRIES = [
  { title:"Start Phase",category:"Turn structure",body:"Both players draw, then the starting player and opponent each choose whether to Energize one card. Cards and abilities cannot be played during this phase." },
  { title:"Roll Phase",category:"Turn structure",body:"Choose a closed Bakugan, use the pre-roll priority window, secretly target an available Core, then resolve the server roll. Double misses repeat immediately." },
  { title:"Batch & Priority",category:"Timing",body:"Cards and abilities enter a LIFO batch. The acting player retains priority. After sequential passes, the newest object resolves; priority returns to the starting player." },
  { title:"Power & Victor",category:"Brawl",body:"After all Power Step plays resolve, compare B-Power (or Damage Rating when an effect says so). Ties are broken by repeatedly flipping and comparing Energy costs." },
  { title:"Damage & Flip",category:"Brawl",body:"Damage is flipped one card at a time. A revealed Flip pauses damage for its owner to play or decline it. FrostStrike increases its cost; Stop ends remaining damage." },
  { title:"Team Attack",category:"Brawl",body:"If all three Bakugan are open and their controller wins, combine their Damage Ratings. Only the attacking Bakugan contributes DoubleStrike and FrostStrike; all three retract afterward." },
  { title:"End Phase",category:"Turn structure",body:"Players receive a final priority window, Energy charges, turn modifiers reset, and hands above seven discard to seven before the next Start Phase." },
  { title:"Roll Accuracy",category:"Digital adaptation",body:"The toy-profile percentage used by the server to resolve a selected Bakugan's simplified physical roll." },
  { title:"Double Core Chance",category:"Digital adaptation",body:"The chance a successful open picks up a second Core. Weighting checks behind the first Core, then in front, then either side." },
  { title:"Physical rotation",category:"Digital adaptation",body:"A Bakugan completes a rotation every four Core distances. A Core three spaces ahead replaces the selected Core as the calculated landing point." },
  { title:"Undo",category:"Platform",body:"Undo restores the immediately previous state only before priority passes or new hidden/random information is revealed." },
  { title:"Disconnect",category:"Platform",body:`A disconnected player has ${MATCH_RECONNECT_GRACE_SECONDS / 60} minutes to reconnect before the remaining player wins.` },
];
