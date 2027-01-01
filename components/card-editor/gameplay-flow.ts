import type {ChoiceSpec,RuleAction,RuleInstruction} from "../../lib/rules/model";
import {isRuleObject} from "../../lib/content/rule-authoring-schema";
import {describeValue,human,summary,uid} from "./rule-logic";

/** A read-only projection of contiguous executable instructions. IDs and source text
 * identify the original draft; the projection is never serialized or compiled. */
export type FlowStep={key:string;start:number;count:number;kind:"scan"|"instruction";title:string;detail:string};

const viewer:ChoiceSpec={id:"orderedCardIds",timing:"resolve",selector:"deck-card",label:"Inspect the top card",chooser:"controller",visibility:"private",minimum:0,maximum:1,owner:"controller",deckScope:{kind:"top",count:1},deckInteraction:"look",viewerOnly:true};
const decision=(id:ChoiceSpec["id"],label:string,visibility:ChoiceSpec["visibility"]="public"):ChoiceSpec=>({id,timing:"resolve",selector:"mode",label,optional:false,chooser:"controller",visibility,minimum:1,maximum:1});
function instruction(id:string,sourceText:string,condition:RuleInstruction["condition"],effect:RuleAction,choices:ChoiceSpec[]):RuleInstruction{
  return {id,sourceText,condition,effects:[effect],actions:[effect],choices,independentChoices:true};
}
// These exact shapes mirror the standard Scan emitted by catalogue-structure.ts.
// A different condition, choice order, viewer, effect, visibility, or extra field
// deliberately prevents recognition rather than concealing a custom behavior.
const standardScan:RuleInstruction[]=[
  instruction("reaction","Then you may reveal an inspected card for its inspection reaction.",{kind:"inspection-reaction"},{kind:"inspection-reaction"},[viewer,{...decision("confirmed","Use inspection reaction?","private"),options:[{id:"yes",label:"Reveal"},{id:"no",label:"Decline"}]},{...decision("targetBakuganId","Choose a combatant for the inspection reaction","private"),selector:"chosen-bakugan",owner:"any"}]),
  instruction("placement","Then Scan: leave the inspected card on top or put it on the bottom.",{kind:"deck-top-matches"},{kind:"scan-bottom"},[viewer,{...decision("mode","Where should this card go?"),options:[{id:"top",label:"Leave on top"},{id:"bottom",label:"Put on bottom"}]}]),
];
export function createScanSteps():RuleInstruction[]{return structuredClone(standardScan).map(step=>({...step,id:uid("instruction")}));}
function stable(value:unknown):unknown{
  if(Array.isArray(value))return value.map(stable);
  if(isRuleObject(value))return Object.fromEntries(Object.keys(value).sort().filter(key=>value[key]!==undefined).map(key=>[key,stable(value[key])]));
  return value;
}
function signature(value:RuleInstruction){const executable=Object.fromEntries(Object.entries(value).filter(([key])=>key!=="id"&&key!=="sourceText"));return JSON.stringify(stable(executable));}
const scanSignatures=standardScan.map(signature);
export function isStandardScan(instructions:readonly RuleInstruction[],index:number):boolean{
  return scanSignatures.every((expected,offset)=>{const actual=instructions[index+offset];return actual!==undefined&&signature(actual)===expected;});
}

const player=(scope:unknown)=>scope===undefined||scope==="controller"?"":scope==="opponent"?"Opponent":scope==="each-player"||scope==="all-players"?"Each player":human(String(scope));
const duration=(value:unknown)=>value==="turn"?"Until end of turn":value==="instant"?"":value?human(String(value)):"";
const statTarget=(scope:unknown)=>scope==="all-friendly"?"Your Bakugan":scope==="all-enemy"?"Opponent’s Bakugan":scope==="all-bakugan"?"All Bakugan":scope==="target"?"Chosen Bakugan":"";
export function flowEffect(value:unknown,names:Record<string,string>={}):{title:string;detail:string}{
  if(!isRuleObject(value))return summary(value,names);
  const base=summary(value,names),amount=describeValue(value.amount),who=player(value.playerScope);
  if(value.kind==="draw")return {title:base.title,detail:who?`${who} draws from their deck.`:"From your deck."};
  if(value.kind==="modify-stat")return {title:`${typeof value.amount==="number"&&value.amount<0?"Reduce":"Modify"} ${human(String(value.stat))} (${typeof value.amount==="number"&&value.amount>0?"+":""}${amount})`,detail:[statTarget(value.scope),value.targetChoiceId?names[String(value.targetChoiceId)]??"Selected target":"",duration(value.duration),value.condition?`If ${flowCondition(value.condition)}`:""].filter(Boolean).join(" · ")};
  if(value.kind==="energize")return {title:`Energize ${amount} card${value.amount===1?"":"s"}`,detail:[`From ${value.source==="self"?"this card":human(String(value.source)).toLowerCase()}`,who,value.enters?human(String(value.enters)):""].filter(Boolean).join(" · ")};
  if(value.kind==="conditional")return {title:`If ${flowCondition(value.condition)}`,detail:"Conditional effect"};
  if(value.kind==="inspection-reaction")return {title:"Activate inspection reaction",detail:"Custom inspection step"};
  if(value.kind==="scan-bottom")return {title:"Place inspected card",detail:"Custom Scan step"};
  return base;
}
export function flowCondition(value:unknown):string{
  if(!isRuleObject(value))return describeValue(value);
  if(value.kind==="inspection-reaction")return "an inspection reaction is available";
  if(value.kind==="deck-top-matches"){
    const criteria=[value.faction?human(String(value.faction)):"",value.excludedType?`not a ${value.excludedType} card`:"",value.minimumCost!==undefined?`costs at least ${value.minimumCost} energy`:""].filter(Boolean);
    return criteria.length?`the top card matches: ${criteria.join(", ")}`:"a valid top card is available";
  }
  if(value.kind==="hero-count")return `you control at least ${describeValue(value.amount)} Heroes`;
  if(value.kind==="discard-count")return `your discard pile contains at least ${describeValue(value.amount)} cards`;
  if(value.kind==="cards-played")return `you have played ${value.comparison==="more-than"?"more than":"at least"} ${describeValue(value.amount)} cards`;
  if(value.kind==="coin-result")return `the coin lands on ${value.result}`;
  if(value.kind==="selection-made")return "a selection was made";
  if(value.kind==="mode-selected")return `the selected option is ${human(String(value.mode))}`;
  if(value.kind==="previous-optional-accepted")return "the previous optional effect was accepted";
  if(value.kind==="always")return "always";
  return describeValue(value);
}
export function flowChoice(value:ChoiceSpec):{title:string;detail:string}{
  const title=value.label?.trim()||`Choose ${human(value.selector).toLowerCase()}`;
  const details=[value.viewerOnly?(value.visibility==="private"?"Look privately":"Inspect"):value.minimum===0&&value.maximum===1?"Choose up to 1":value.minimum===1&&value.maximum===1?"Choose 1":value.minimum!==undefined||value.maximum!==undefined?`Choose ${describeValue(value.minimum)} to ${describeValue(value.maximum)}`:"",value.chooser!=="controller"?`${human(value.chooser)} chooses`:"",value.owner?value.owner==="controller"?"Your cards":value.owner==="any"?"Either player’s cards":`${human(value.owner)} pool`:"",value.timing!=="resolve"?human(value.timing):"",value.optional&&!value.viewerOnly?"Optional":""];
  return {title,detail:details.filter(Boolean).join(" · ")};
}
export function projectGameplayFlow(instructions:readonly RuleInstruction[],names:Record<string,string>={}):FlowStep[]{
  const result:FlowStep[]=[];
  for(let i=0;i<instructions.length;){
    const item=instructions[i],key=item.id+":"+i;
    if(isStandardScan(instructions,i)){result.push({key,start:i,count:2,kind:"scan",title:"Scan",detail:"Inspect the top card of your deck; leave it on top or put it on the bottom."});i+=2;continue;}
    const effects=item.effects.map(effect=>flowEffect(effect,names));
    const title=effects.length===1?effects[0].title:effects.length?effects.map(effect=>effect.title).join(" → "):"Empty step";
    const detail=[item.condition.kind!=="always"?`If ${flowCondition(item.condition)}`:"",item.choices.length?item.choices.map(choice=>flowChoice(choice).title).join("; "):"",effects.length===1?effects[0].detail:"",item.repeatWhileSelected?"Repeats after selection":""].filter(Boolean).join(" · ");
    result.push({key,start:i,count:1,kind:"instruction",title,detail});i++;
  }
  return result;
}
/** Swap complete adjacent groups; never split a standard mechanic or reorder its internals. */
export function moveFlowStep(instructions:readonly RuleInstruction[],steps:readonly FlowStep[],index:number,direction:-1|1):RuleInstruction[]{
  const a=steps[index],b=steps[index+direction];if(!a||!b)return [...instructions];
  const first=a.start<b.start?a:b,second=first===a?b:a;
  return [...instructions.slice(0,first.start),...instructions.slice(second.start,second.start+second.count),...instructions.slice(first.start,first.start+first.count),...instructions.slice(second.start+second.count)];
}
export function isEmptyStep(instruction:RuleInstruction){return instruction.condition.kind==="always"&&!instruction.choices.length&&!instruction.effects.length&&!instruction.sourceText&&!instruction.repeatWhileSelected&&!instruction.independentChoices;}
