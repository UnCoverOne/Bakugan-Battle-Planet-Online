/** Original, compact procedural effects. Durations are seconds; frequencies Hz.
 * A sound is one voice, even when composed of several layers. No network assets. */
export type SoundBus="interface"|"battlefield"|"sequence"|"alert"|"notification";
export type Tone={wave:OscillatorType|"noise";from:number;to:number;length:number;gain:number;at?:number;attack?:number;filter?:number};
export type SoundProfile={bus:SoundBus;priority:number;layers:readonly Tone[]};
const tone=(wave:Tone["wave"],from:number,to:number,length:number,gain:number,at=0,attack=.006):Tone=>({wave,from,to,length,gain,at,attack});
const noise=(filter:number,length:number,gain:number,at=0):Tone=>({...tone("noise",1,1,length,gain,at,.003),filter});
const effect=(bus:SoundBus,priority:number,...layers:Tone[]):SoundProfile=>({bus,priority,layers});
export const SOUND_LIBRARY={
 "social-message":effect("notification",2,tone("sine",590,550,.14,.08,0,.015)),
 "social-friend":effect("notification",2,tone("sine",650,650,.23,.08,0,.015),tone("sine",1300,1300,.12,.012,0,.018)),
 "social-invite":effect("notification",3,tone("sine",660,660,.19,.075,0,.015),tone("sine",495,495,.22,.07,.15,.015)),
 "ui-click":effect("interface",0,tone("sine",620,410,.055,.035)),
 draw:effect("battlefield",1,noise(3200,.095,.044),tone("triangle",380,610,.08,.027)),
 card:effect("battlefield",2,noise(1400,.065,.045),tone("triangle",290,155,.085,.065)),
 energize:effect("battlefield",2,tone("sine",320,740,.14,.065),tone("triangle",740,1040,.08,.033,.08)),
 discard:effect("battlefield",1,noise(1600,.085,.047),tone("triangle",240,130,.09,.04)),
 charge:effect("battlefield",1,tone("sine",520,820,.10,.045),tone("triangle",780,1040,.06,.025,.055)),
 evolve:effect("battlefield",3,tone("triangle",240,480,.23,.055),tone("sine",480,960,.16,.045,.10)),
 core:effect("battlefield",2,noise(2600,.055,.037),tone("triangle",960,450,.095,.048),tone("sine",220,145,.10,.055)),
 "core-return":effect("battlefield",1,tone("sine",520,270,.14,.05),noise(2100,.05,.025,.09)),
 roll:effect("sequence",3,noise(800,.24,.045),tone("triangle",175,760,.17,.045),noise(1400,.32,.022,.15)),
 "roll-contact":effect("sequence",3,tone("triangle",95,45,.12,.052),tone("sine",750,430,.105,.035),noise(2700,.07,.03)),
 "roll-collision":effect("sequence",3,tone("triangle",120,55,.14,.065),noise(1700,.12,.048),tone("sine",900,460,.13,.035)),
 "roll-miss":effect("sequence",2,tone("triangle",185,75,.11,.025)),
 "roll-result":effect("sequence",3,tone("triangle",340,510,.12,.065),tone("sine",680,810,.16,.045,.08)),
 "core-transfer":effect("sequence",2,tone("sine",350,1050,.25,.045),noise(2500,.05,.025,.18)),
 "core-land":effect("sequence",2,noise(2400,.045,.03),tone("sine",820,450,.08,.04)),
 damage:effect("battlefield",3,noise(500,.14,.075),tone("triangle",145,55,.18,.095)),
 armor:effect("sequence",3,tone("triangle",990,590,.15,.058),noise(3600,.10,.045),tone("sine",440,330,.18,.04)),
 "damage-complete":effect("sequence",2,tone("sine",440,550,.12,.045),tone("sine",660,660,.14,.035,.085)),
 phase:effect("sequence",1,tone("sine",400,510,.09,.035),tone("sine",610,710,.09,.03,.075)),
 priority:effect("alert",1,tone("sine",660,540,.08,.04)),
 decision:effect("alert",2,tone("sine",540,650,.11,.04),tone("sine",800,800,.08,.025,.10)),
 "batch-resolved":effect("battlefield",2,tone("triangle",350,600,.12,.055)),
 "batch-negated":effect("battlefield",2,tone("triangle",360,150,.14,.05),noise(1300,.09,.03)),
 "coin-toss":effect("sequence",2,tone("triangle",550,1100,.16,.04),noise(3900,.12,.025)),
 "coin-land":effect("sequence",3,tone("triangle",1300,680,.12,.055),tone("sine",870,410,.14,.04,.025)),
 "tie-reveal":effect("sequence",2,noise(2600,.09,.04),tone("triangle",350,630,.09,.042)),
 "tie-equal":effect("sequence",3,tone("sine",440,440,.17,.05),tone("sine",440,440,.17,.045,.18)),
 "brawl-victor":effect("sequence",3,tone("triangle",294,440,.17,.055),tone("sine",587,587,.18,.04,.10)),
 "tie-victor":effect("sequence",4,tone("triangle",392,588,.19,.065),tone("sine",784,784,.25,.045,.12)),
 victory:effect("sequence",5,tone("triangle",392,392,.2,.08),tone("triangle",494,494,.23,.07,.12),tone("triangle",587,784,.32,.075,.24)),
 defeat:effect("sequence",5,tone("triangle",392,330,.22,.07),tone("sine",294,220,.32,.065,.15)),
 "draw-game":effect("sequence",4,tone("sine",440,440,.2,.06),tone("triangle",330,440,.28,.05,.13)),
 chat:effect("alert",1,tone("sine",760,880,.06,.04)),
 "hero-confirm":effect("sequence",3,tone("triangle",294,370,.11,.065),tone("sine",588,740,.09,.035)),
 "hero-confirm-2":effect("sequence",3,tone("triangle",370,466,.11,.07),tone("sine",740,932,.09,.035)),
 "hero-confirm-3":effect("sequence",3,tone("triangle",466,587,.12,.075),tone("sine",932,1174,.1,.04)),
 "alternate-impact":effect("sequence",5,noise(380,.26,.085),tone("triangle",118,54,.28,.11),tone("sawtooth",150,65,.19,.035)),
 "alternate-victory":effect("sequence",5,tone("triangle",392,392,.22,.075),tone("triangle",494,494,.25,.065,.12),tone("triangle",587,784,.48,.075,.24),tone("sine",784,784,.40,.04,.36)),
} as const satisfies Record<string,SoundProfile>;
export type SoundName=keyof typeof SOUND_LIBRARY;
export type TimedCue={at:number;sound:SoundName;key?:string};

