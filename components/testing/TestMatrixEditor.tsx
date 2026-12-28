"use client";
import {useEffect,useRef,useState,type PointerEvent} from "react";
import {createPortal} from "react-dom";
import {HEX_CELLS,type MatchState} from "../../lib/game";
import type {TestEdit,TestIntervention} from "../../lib/testing/intervention";
import type {Seat} from "../../lib/testing/scenario";
import {cellPolygon,cellPosition,MATRIX_CORE_SIZE,MATRIX_VIEW_BOX} from "../gameplay/hideMatrixGeometry";
import {playerUsesOppositeMatrixPerspective} from "../gameplay/matrixPerspectiveState";
import {TestCoreCataloguePicker} from "./TestCoreCataloguePicker";
import {LucideIcon} from "../design-system/LucideIcon";
import menuStyles from "./TestContextMenu.module.css";
import styles from "./TestMatrixEditor.module.css";

export function TestMatrixEditor({region,match,playerId,seat,busy,fixedInventory=false,onApply,onClose}:{region:HTMLElement;match:MatchState;playerId:string;seat:Seat;busy:boolean;fixedInventory?:boolean;onApply:(edit:TestIntervention)=>Promise<boolean>;onClose:()=>void}){
 const opposite=playerUsesOppositeMatrixPerspective(match,playerId);
 const [menu,setMenu]=useState<{cell:string;x:number;y:number}|null>(null),[picker,setPicker]=useState<{cell:string;coreId?:string}|null>(null);
 const [selected,setSelected]=useState(""),[drag,setDrag]=useState<{id:string;x:number;y:number}|null>(null),[error,setError]=useState(""),[working,setWorking]=useState(false),[owner,setOwner]=useState<Seat>(seat);
 const start=useRef<{id:string;x:number;y:number;pointer:number}|null>(null),svg=useRef<SVGSVGElement>(null);
 const placements=match.placements.filter(p=>!p.attachedTo);
 const locked=busy||working;
 const inventoryLocked=fixedInventory||["lobby","startingPlayer","placement","retract"].includes(match.phase);
 const position=(cell:string)=>cellPosition(cell,opposite)!;
 const occupied=(cell:string)=>match.placements.find(p=>p.cell===cell);
 const selectedCore=placements.find(p=>p.core.id===selected);
 const apply=async(label:string,edit:TestEdit)=>{if(locked)return false;setWorking(true);setError("");try{const ok=await onApply({label,edits:[edit]});if(!ok)setError("Change could not be applied.");return ok;}catch(cause){setError(cause instanceof Error?cause.message:"Change could not be applied.");return false;}finally{setWorking(false);}};
 useEffect(()=>{const handle=(e:KeyboardEvent)=>{if(e.key==="Escape"&&!picker){e.preventDefault();e.stopPropagation();if(menu)setMenu(null);else if(selected)setSelected("");else if(!locked)onClose();}};window.addEventListener("keydown",handle);return()=>window.removeEventListener("keydown",handle);},[menu,picker,selected,locked,onClose]);
 const hit=(x:number,y:number)=>document.elementFromPoint(x,y)?.closest("[data-test-matrix-cell]")?.getAttribute("data-test-matrix-cell");
 const point=(e:PointerEvent<SVGSVGElement>)=>{const matrix=svg.current?.getScreenCTM();return matrix?new DOMPoint(e.clientX,e.clientY).matrixTransform(matrix.inverse()):null;};
 const open=(cell:string,x:number,y:number)=>{setOwner(seat);setMenu({cell,x,y});setError("");};
 const move=(id:string,cell:string)=>{if(occupied(cell)?.attachedTo){setError("That cell is reserved by a held BakuCore.");return;}void apply("Move BakuCore",{type:"move-core",coreId:id,cell});setSelected("");};
 const target=menu?occupied(menu.cell):undefined;
 const free=menu?HEX_CELLS.filter(c=>!occupied(c.id)).sort((a,b)=>{const origin=position(menu.cell),pa=position(a.id),pb=position(b.id);return Math.hypot(pa.x-origin.x,pa.y-origin.y)-Math.hypot(pb.x-origin.x,pb.y-origin.y);})[0]?.id:undefined;
 return <>
 {createPortal(<>
  <svg ref={svg} className={styles.matrix} viewBox={MATRIX_VIEW_BOX} preserveAspectRatio="xMidYMid meet" aria-label="Editable Hide Matrix" data-test-matrix-editor onPointerMove={e=>{const source=start.current,p=point(e);if(source&&p&&Math.hypot(e.clientX-source.x,e.clientY-source.y)>4)setDrag({id:source.id,x:p.x,y:p.y});}} onPointerUp={e=>{const source=start.current;start.current=null;const cell=hit(e.clientX,e.clientY);if(svg.current?.hasPointerCapture(e.pointerId))svg.current.releasePointerCapture(e.pointerId);if(source&&cell&&Math.hypot(e.clientX-source.x,e.clientY-source.y)>4){move(source.id,cell);}else if(source){const local=placements.find(p=>p.core.id===source.id);if(local&&selectedCore&&selectedCore.cell!==local.cell)move(selectedCore.core.id,local.cell);else setSelected(source.id);}setDrag(null);}} onPointerCancel={()=>{start.current=null;setDrag(null);}}>
   {HEX_CELLS.map(cell=>{const core=occupied(cell.id),p=position(cell.id),isFreeCore=core&&!core.attachedTo;return <g key={cell.id} data-test-matrix-cell={cell.id} role="button" tabIndex={0} aria-label={core?core.core.name+(core.attachedTo?", held":""):"Empty cell "+cell.id} data-selected={core?.core.id===selected||undefined} onContextMenu={e=>{e.preventDefault();e.stopPropagation();open(cell.id,e.clientX,e.clientY);}} onPointerDown={e=>{if(e.button!==0||locked||!isFreeCore)return;start.current={id:core.core.id,x:e.clientX,y:e.clientY,pointer:e.pointerId};svg.current?.setPointerCapture(e.pointerId);}} onClick={e=>{if(locked||drag)return;if(selectedCore&&selectedCore.cell!==cell.id){move(selectedCore.core.id,cell.id);return;}if(isFreeCore)setSelected(core.core.id);else open(cell.id,e.clientX,e.clientY);}} onKeyDown={e=>{if(e.key==="Enter"||e.key===" "||e.key==="ContextMenu"||(e.shiftKey&&e.key==="F10")){e.preventDefault();const r=e.currentTarget.getBoundingClientRect();if(selectedCore&&!core&&e.key==="Enter")move(selectedCore.core.id,cell.id);else open(cell.id,r.left+r.width/2,r.top+r.height/2);}}}>
    <polygon points={cellPolygon(cell.id,opposite)} className={styles.cell} data-occupied={Boolean(core)} data-held={Boolean(core?.attachedTo)}/>
    {isFreeCore&&<image href={core.core.art} x={p.x-MATRIX_CORE_SIZE/2} y={p.y-MATRIX_CORE_SIZE/2} width={MATRIX_CORE_SIZE} height={MATRIX_CORE_SIZE} opacity={drag?.id===core.core.id?0.45:1} pointerEvents="none"/>}
   </g>;})}
   {drag&&<image href={placements.find(p=>p.core.id===drag.id)?.core.art} x={drag.x-MATRIX_CORE_SIZE/2} y={drag.y-MATRIX_CORE_SIZE/2} width={MATRIX_CORE_SIZE} height={MATRIX_CORE_SIZE} pointerEvents="none"/>}
  </svg>
  <div className={styles.toolbar}><span>Editing Hide Matrix</span>{selectedCore&&<button type="button" className="bb-button" onClick={e=>{const r=e.currentTarget.getBoundingClientRect();open(selectedCore.cell,r.left,r.top);}}>Actions</button>}<button type="button" className="bb-button" disabled={locked||!!picker} onClick={onClose}><LucideIcon name="check" size={16}/> Done</button>{error&&<span role="alert">{error}</span>}</div>
 </>,region)}
 {createPortal(<>
  {menu&&<div className={menuStyles.overlay} onPointerDown={e=>{if(e.target===e.currentTarget)setMenu(null);}} onContextMenu={e=>{e.preventDefault();e.stopPropagation();}}><div className={menuStyles.menu} role="menu" style={{left:Math.max(8,Math.min(menu.x,window.innerWidth-275)),top:Math.max(8,Math.min(menu.y,window.innerHeight-250))}}>
   <strong>{target?.core.name??"Empty cell"}</strong>
   {target?<>{!target.attachedTo&&<button disabled={inventoryLocked||!free||locked} onClick={()=>{if(free)void apply("Duplicate BakuCore",{type:"duplicate-core",coreId:target.core.id,cell:free});setMenu(null);}}>Duplicate</button>}<button disabled={locked} onClick={()=>{setPicker({cell:menu.cell,coreId:target.core.id});setMenu(null);}}>Replace</button>{!target.attachedTo&&match.players.some(p=>p.bakugan.some(b=>b.open))&&<select data-bb-control="field" aria-label="Attach BakuCore to" value="" disabled={locked} onChange={e=>{if(e.target.value){void apply("Attach BakuCore",{type:"attach-core",coreId:target.core.id,bakuganId:e.target.value});setMenu(null);}}}><option value="">Attach to…</option>{match.players.flatMap(p=>p.bakugan.filter(b=>b.open).map(b=><option key={b.id} value={b.id}>{b.name}</option>))}</select>}{target.attachedTo?<button disabled={locked} onClick={()=>{void apply("Detach BakuCore",{type:"attach-core",coreId:target.core.id,bakuganId:null});setMenu(null);}}>Detach</button>:<button disabled={inventoryLocked||locked} onClick={()=>{void apply("Delete BakuCore",{type:"remove-core",coreId:target.core.id});setMenu(null);}}>Delete</button>}</>:<><label className={styles.owner}>Owner <select data-bb-control="field" value={owner} onChange={e=>setOwner(e.target.value as Seat)}><option value="A">Player 1</option><option value="B">Player 2</option></select></label><button disabled={inventoryLocked||locked} onClick={()=>{setPicker({cell:menu.cell});setMenu(null);}}>Add BakuCore</button></>}
   <button onClick={()=>{setMenu(null);onClose();}}>Finish editing</button>
  </div></div>}
  {picker&&<TestCoreCataloguePicker mode={picker.coreId?"replace":"add"} onClose={()=>setPicker(null)} onSelect={catalogId=>picker.coreId?apply("Replace BakuCore",{type:"replace-matrix-core",coreId:picker.coreId,catalogId}):apply("Add BakuCore",{type:"add-core",seat:owner,catalogId,cell:picker.cell})}/>}
 </>,document.body)}
 </>;
}
