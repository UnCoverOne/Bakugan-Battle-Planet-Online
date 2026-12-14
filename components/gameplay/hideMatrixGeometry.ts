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

// The two stacks occupy the upper-left and lower-right corners. A half-turn
// preserves those quadrants, so both players get the same fit. Include held
// cells to keep the matrix stationary through pickup, transfer and return.
export function portraitMatrixLimits(placements: readonly {cell:string}[]) {
  let stackExtent = HEX_RADIUS;
  let characterExtent = HEX_RADIUS;
  for (const {cell} of placements) {
    const point = cellPosition(cell);
    if (!point) continue;
    const x = point.x - GRID_CENTER_X;
    const y = point.y - GRID_CENTER_Y;
    // Enlarged three-row stacks can extend past the horizontal midline.
    // Constrain the horizontal extent of every occupied hex, including
    // those in the adjacent quadrant, to keep their hit regions clear.
    stackExtent = Math.max(stackExtent, Math.abs(x) + HEX_RADIUS);
    if (x * y <= 0) characterExtent = Math.max(characterExtent, Math.abs(y) + HEX_RADIUS);
  }
  return {
    "--matrix-stack-fit": MATRIX_VIEW_WIDTH / stackExtent,
    "--matrix-character-fit": MATRIX_VIEW_WIDTH / characterExtent,
  };
}
