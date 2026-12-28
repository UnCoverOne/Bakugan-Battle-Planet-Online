"use client";
import type {ChangeEvent,FocusEvent} from "react";
import type {Seat} from "../../lib/testing/scenario";
import styles from "./TestPropertyControls.module.css";
export function TestSeatSwitch({value,onChange,label="Choose player"}:{value:Seat;onChange:(seat:Seat)=>void;label?:string}){
 return <div className={styles.switch} role="group" aria-label={label}>{(["A","B"] as const).map(seat=><button data-bb-control="button" type="button" key={seat} aria-pressed={seat===value} onClick={()=>onChange(seat)}>Player {seat}</button>)}</div>;
}
export function TestNumberField({label,value,min,max,onChange,commitOnBlur=false}:{label:string;value:number;min:number;max:number;onChange:(n:number)=>void;commitOnBlur?:boolean}){
 const commit=(input:HTMLInputElement)=>{const n=input.valueAsNumber;if(Number.isSafeInteger(n)&&n>=min&&n<=max){if(n!==value)onChange(n);}else input.value=String(value);};
 return <div data-bb-control="stepper" className={styles.number}><button data-bb-control="button" type="button" aria-label={"Decrease "+label} disabled={value<=min} onClick={()=>onChange(Math.max(min,value-1))}>−</button><input data-bb-control="field" aria-label={label} type="number" min={min} max={max} step={1} {...(commitOnBlur?{defaultValue:value,onBlur:(e:FocusEvent<HTMLInputElement>)=>commit(e.currentTarget)}:{value,onChange:(e:ChangeEvent<HTMLInputElement>)=>{const n=e.currentTarget.valueAsNumber;if(Number.isSafeInteger(n)&&n>=min&&n<=max)onChange(n);}})}/><button data-bb-control="button" type="button" aria-label={"Increase "+label} disabled={value>=max} onClick={()=>onChange(Math.min(max,value+1))}>+</button></div>;
}
