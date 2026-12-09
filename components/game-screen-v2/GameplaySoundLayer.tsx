"use client";

import { useEffect, useRef } from "react";
import {alternateWinDefinitions} from "./alternateWinPresentation";
import {usePresentationTransition} from "./animation/events/PresentationEventsProvider";
import {eventsOf,type PresentationTransition} from "./animation/events/presentationEvents";
import {semanticSoundCues,type SoundName} from "./animation/definitions/soundCues";
import {useMotionRuntime} from "./animation/core/useMotionRuntime";
import {useReducedMotion} from "../application/useReducedMotion";
import { useMatchSelector } from "./matchStore";

type ToneProfile = { frequency: number; end: number; duration: number; wave: OscillatorType };

const SOUND: Record<SoundName, ToneProfile> = {
  draw: { frequency: 420, end: 620, duration: .09, wave: "triangle" },
  card: { frequency: 260, end: 390, duration: .12, wave: "square" },
  core: { frequency: 180, end: 120, duration: .13, wave: "triangle" },
  roll: { frequency: 120, end: 520, duration: .26, wave: "sawtooth" },
  damage: { frequency: 110, end: 65, duration: .18, wave: "square" },
  priority: { frequency: 660, end: 540, duration: .08, wave: "sine" },
  victory: { frequency: 392, end: 784, duration: .42, wave: "triangle" },
  chat: { frequency: 760, end: 880, duration: .06, wave: "sine" },
};

let audioContext: AudioContext | null = null;

function context() {
  const AudioContextApi = window.AudioContext
    ?? (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioContextApi) return null;
  audioContext ??= new AudioContextApi();
  return audioContext;
}

function playTone(profile: ToneProfile, volume: number, gainScale = 1) {
  const ctx = context();
  if (!ctx || volume<=0) return;
  const now = ctx.currentTime;
  const oscillator = ctx.createOscillator();
  const gain = ctx.createGain();
  oscillator.type = profile.wave;
  oscillator.frequency.setValueAtTime(profile.frequency, now);
  oscillator.frequency.exponentialRampToValueAtTime(Math.max(1, profile.end), now + profile.duration);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(Math.max(.0001, volume * .12 * gainScale), now + .008);
  gain.gain.exponentialRampToValueAtTime(.0001, now + profile.duration);
  oscillator.connect(gain).connect(ctx.destination);
  oscillator.start(now);
  oscillator.stop(now + profile.duration + .02);
}

function play(name: SoundName, volume: number) {
  playTone(SOUND[name], volume);
}

export function GameplaySoundLayer() {
  const runtime=useMotionRuntime(),reduced=useReducedMotion();
  const transition=usePresentationTransition();
  const enabled = useMatchSelector((state) => state.settings.gameSoundsEnabled == null
    ? state.settings.soundEnabled == null
      ? state.settings.sound !== false
      : state.settings.soundEnabled !== false
    : state.settings.gameSoundsEnabled !== false);
  const volume = useMatchSelector((state) => {
    const legacy = Number(state.settings.soundVolume ?? .55);
    const gamePercent = Number(state.settings.gameSoundVolume ?? (legacy <= 1 ? legacy * 100 : legacy));
    const masterPercent = Number(state.settings.masterVolume ?? 100);
    return Math.max(0, Math.min(1, gamePercent / 100))
      * Math.max(0, Math.min(1, masterPercent / 100));
  });
  const consumed=useRef<PresentationTransition|null>(null);
  useEffect(()=>{
    // The provider retains the same transition across same-version renders.
    // Settings changes may cancel a cue, but cannot replay an old event.
    if(consumed.current===transition)return;
    consumed.current=transition;
    if(!enabled||volume<=0||transition.continuity!=="adjacent"||document.hidden)return;
    const event=eventsOf(transition,"alternate-win")[0];
    const alternate=alternateWinDefinitions.find(d=>d.id===event?.payload.definitionId);
    let cancelAudio:(()=>void)|undefined;
    if(event&&alternate&&!runtime.isSettled(event.id)){
      const cues=alternate.cues;let next=0;
      cancelAudio=runtime.schedule({id:runtime.nextId("alternate-audio:"+event.id),resource:"gameplay:alternate-audio",duration:reduced?alternate.reducedDuration:alternate.duration,onFrame:p=>{
        if(reduced){if(next===0){next++;play("victory",volume);}return;}
        while(next<cues.length&&p*alternate.duration>=cues[next].at){const cue=cues[next++];if(p*alternate.duration-cue.at<250)playTone(cue,volume,cue.gain);}
      }});
    }
    const unsubscribe=runtime.subscribe(()=>{if(event&&runtime.isSettled(event.id))cancelAudio?.();});
    const names=semanticSoundCues(transition);
    let cancelOrdinary:(()=>void)|undefined;
    if(names.length){
      let next=0;const duration=names.length*70+1;
      cancelOrdinary=runtime.schedule({id:runtime.nextId("semantic-sounds"),resource:"gameplay:ordinary-audio",duration,onFrame:progress=>{
        const elapsed=progress*duration;
        while(next<names.length&&elapsed>=next*70){const index=next++;if(elapsed-index*70<250)play(names[index],volume);}
      }});
    }
    return()=>{unsubscribe();cancelAudio?.();cancelOrdinary?.();};
  },[enabled,transition,volume,runtime,reduced]);
  return null;
}
