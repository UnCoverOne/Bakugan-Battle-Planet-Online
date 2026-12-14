import { HEX_CELLS, HIDE_MATRIX_RADIUS } from "../../lib/game";
import { BATTLE_PLANET_PHYSICAL_SIMULATION_PROFILE } from "../../lib/rules/physical-simulation";
import { orientMatrixPoint } from "./matrixPerspectiveState";

export const { gridWidth: GRID_WIDTH, gridHeight: GRID_HEIGHT, hexRadius: HEX_RADIUS } =
  BATTLE_PLANET_PHYSICAL_SIMULATION_PROFILE.geometry;
export const GRID_CENTER_X = GRID_WIDTH / 2;
export const GRID_CENTER_Y = GRID_HEIGHT / 2;
export const HEX_HEIGHT = Math.sqrt(3) * HEX_RADIUS;
export const MATRIX_CORE_SIZE = 80;
export const MATRIX_WIDTH = HEX_RADIUS * (3 * HIDE_MATRIX_RADIUS + 2);
export const MATRIX_HEIGHT = HEX_HEIGHT * (2 * HIDE_MATRIX_RADIUS + 1);
export const MATRIX_VIEW_WIDTH = MATRIX_WIDTH + 8;
export const MATRIX_VIEW_HEIGHT = MATRIX_HEIGHT + 8;
export const MATRIX_VIEW_X = GRID_CENTER_X - MATRIX_VIEW_WIDTH / 2;
export const MATRIX_VIEW_Y = GRID_CENTER_Y - MATRIX_VIEW_HEIGHT / 2;
export const MATRIX_VIEW_BOX = `${MATRIX_VIEW_X} ${MATRIX_VIEW_Y} ${MATRIX_VIEW_WIDTH} ${MATRIX_VIEW_HEIGHT}`;

export function cellPosition(cellId: string, oppositePerspective = false) {
  const cell = HEX_CELLS.find(candidate => candidate.id === cellId);
  if (!cell) return null;
  return orientMatrixPoint({ x: GRID_CENTER_X + cell.q * HEX_RADIUS * 1.5,
    y: GRID_CENTER_Y + (cell.r + cell.q / 2) * HEX_HEIGHT }, oppositePerspective, GRID_WIDTH, GRID_HEIGHT);
}
export function hexVertices(x: number, y: number) {
  return Array.from({length:6}, (_, i) => ({x:x+HEX_RADIUS*Math.cos(i*Math.PI/3), y:y+HEX_RADIUS*Math.sin(i*Math.PI/3)}));
}
export function cellPolygon(id: string, opposite = false) {
  const p = cellPosition(id, opposite);
  return p ? hexVertices(p.x,p.y).map(v => `${v.x},${v.y}`).join(" ") : "";
}
const key = (p: {x:number;y:number}) => `${p.x.toFixed(5)},${p.y.toFixed(5)}`;
const edges = new Map<string,{a:{x:number;y:number};b:{x:number;y:number}}>();
for (const cell of HEX_CELLS) {
  const p = cellPosition(cell.id)!;
  const vertices = hexVertices(p.x,p.y);
  vertices.forEach((a,i) => {
    const b=vertices[(i+1)%6], id=[key(a),key(b)].sort().join("|");
    if (!edges.has(id)) edges.set(id,{a,b});
  });
}
export const MATRIX_EDGES = [...edges.values()];
export const MATRIX_EDGE_PATH = MATRIX_EDGES.map(({a,b}) => `M${a.x} ${a.y}L${b.x} ${b.y}`).join(" ");

export function matrixFit(width:number,height:number) {
  const scale=Math.min(width/MATRIX_VIEW_WIDTH,height/MATRIX_VIEW_HEIGHT);
  return {scale,x:(width-MATRIX_VIEW_WIDTH*scale)/2,y:(height-MATRIX_VIEW_HEIGHT*scale)/2};
}
export function matrixDisplayPoint(point:{x:number;y:number},width:number,height:number) {
  const fit=matrixFit(width,height);
  return {x:fit.x+(point.x-MATRIX_VIEW_X)*fit.scale,y:fit.y+(point.y-MATRIX_VIEW_Y)*fit.scale};
}

export type MatrixObstacle = {left:number;top:number;right:number;bottom:number};

/** Largest centred uniform scale whose occupied hexes avoid the actual
 * card territories. SAT gives the exact forbidden scale interval for each
 * hex/rectangle pair, including diagonal corner separation. Empty hexes
 * may pass behind card zones. Retain attached cells in the caller's set. */
export function portraitMatrixScale(width:number,height:number,cells:readonly string[],obstacles:readonly MatrixObstacle[],padding=5){
  const max=matrixFit(width*.96,height*.66).scale;
  if(!Number.isFinite(max)||max<=0)return 0;
  const intervals:{lo:number;hi:number}[]=[];
  const axes=[{x:1,y:0},{x:0,y:1},{x:Math.sqrt(3)/2,y:.5},{x:Math.sqrt(3)/2,y:-.5}];
  for(const id of new Set(cells)){
    const p=cellPosition(id);if(!p)continue;
    for(const opposite of [false,true]){
      const sign=opposite?-1:1;
      const vertices=hexVertices(sign*(p.x-GRID_CENTER_X),sign*(p.y-GRID_CENTER_Y));
      for(const obstacle of obstacles){
        const l=obstacle.left-width/2-padding,r=obstacle.right-width/2+padding;
        const t=obstacle.top-height/2-padding,b=obstacle.bottom-height/2+padding;
        let lo=0,hi=max;
        for(const axis of axes){
          const h=vertices.map(v=>v.x*axis.x+v.y*axis.y);
          const rect=[l*axis.x+t*axis.y,l*axis.x+b*axis.y,r*axis.x+t*axis.y,r*axis.x+b*axis.y];
          // Collision requires max(hex)*scale >= min(rect) and
          // min(hex)*scale <= max(rect) on every separating axis.
          const constraints=[[Math.max(...h),Math.min(...rect)],[-Math.min(...h),-Math.max(...rect)]];
          for(const [coefficient,limit] of constraints){
            if(coefficient>1e-9)lo=Math.max(lo,limit/coefficient);
            else if(coefficient< -1e-9)hi=Math.min(hi,limit/coefficient);
            else if(limit>0){lo=1;hi=0;}
          }
          if(lo>hi)break;
        }
        if(lo<=hi&&hi>=0&&lo<=max)intervals.push({lo:Math.max(0,lo),hi});
      }
    }
  }
  // Start at the full preferred fit and back off only through forbidden
  // intervals. Overlapping intervals are handled by repeated descent.
  let scale=max;
  for(let i=0;i<=intervals.length;i++){
    const collisions=intervals.filter(({lo,hi})=>scale>=lo-1e-9&&scale<=hi+1e-9);
    if(!collisions.length)return Math.max(0,scale);
    scale=Math.min(...collisions.map(i=>i.lo))-1e-7;
    if(scale<=0)return 0;
  }
  return Math.max(0,scale);
}
