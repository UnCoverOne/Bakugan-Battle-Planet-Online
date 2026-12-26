import type {TestCardLocation} from "../../lib/testing/intervention";
import type {MatchState} from "../../lib/game";
import type {Seat,ScenarioZone} from "../../lib/testing/scenario";

export type TestEditorTarget={seat:Seat;zone?:ScenarioZone|"evo"|"gear";cardId?:string;bakuganSlot?:number;coreId?:string;picker?:"add"|"replace"|"character";section?:"Match"|"Players"|"Cards"|"Bakugan"|"Hide Matrix"|"Effects"|"Advanced"};
export type TestContextTarget={seat:Seat;zone?:TestCardLocation["zone"];cardId?:string;bakuganId?:string;coreId?:string;matrix?:boolean;energy?:boolean;stat?:"power"|"damage";match?:boolean;player?:boolean;pendingDamage?:boolean;batch?:boolean};
export function resolveTestContext(match:MatchState,seat:Seat,target:Element|null,matrix=false):TestContextTarget{
 const owner=target?.closest("[data-zone-owner]")?.getAttribute("data-zone-owner");
 const hudId=target?.closest("[data-target-player-id]")?.getAttribute("data-target-player-id");
 const selectedSeat:Seat=hudId?match.players[1].id===hudId?"B":"A":owner==="opponent"?(seat==="A"?"B":"A"):seat;
 const kind=target?.closest("[data-evo-stack]")?"evo":target?.closest("[data-zone-kind]")?.getAttribute("data-zone-kind");
 const zone:TestContextTarget["zone"]=kind==="discard-pile"?"discard":kind==="hero"?"heroes":kind==="baku-gear"?"gear":kind==="hand"||kind==="deck"||kind==="energy"||kind==="evo"?kind:undefined;
 const cell=target?.closest("[data-core-cell]")?.getAttribute("data-core-cell");
 const stat=target?.closest("[data-test-stat]")?.getAttribute("data-test-stat") as "power"|"damage"|undefined;
 return {seat:selectedSeat,zone,cardId:target?.closest("[data-card-id]")?.getAttribute("data-card-id")??undefined,bakuganId:target?.closest("[data-bakugan-id]")?.getAttribute("data-bakugan-id")??(stat?match.selected[match.players[selectedSeat==="A"?0:1].id]:undefined),coreId:match.placements.find(p=>p.cell===cell)?.core.id,matrix:matrix||Boolean(target?.closest("[data-hide-matrix-region]")),energy:Boolean(target?.closest("[data-floating-energy]")),stat,pendingDamage:Boolean(target?.closest("[data-damage-indicator]")),batch:Boolean(target?.closest("[data-batch-presentation]")),match:Boolean(target?.closest("[data-turn-progress-tracker]")),player:Boolean(hudId)};
}
