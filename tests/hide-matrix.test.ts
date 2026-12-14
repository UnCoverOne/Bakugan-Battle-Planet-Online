import assert from "node:assert/strict";
import test from "node:test";
import { HEX_CELLS, CENTER_CELL, HIDE_MATRIX_RADIUS, legalPlacementCells, type MatchState } from "../lib/game";
import { portraitMatrixScale, HEX_RADIUS, cellPosition, MATRIX_EDGES, MATRIX_WIDTH, MATRIX_HEIGHT, MATRIX_VIEW_WIDTH, MATRIX_VIEW_HEIGHT, matrixFit, matrixDisplayPoint, GRID_CENTER_X, GRID_CENTER_Y } from "../components/gameplay/hideMatrixGeometry";
test("radius five extends stable axial IDs without changing the centre",()=>{
  assert.equal(HIDE_MATRIX_RADIUS,5);
  assert.equal(HEX_CELLS.length,91);
  assert.equal(new Set(HEX_CELLS.map(c=>c.id)).size,91);
  assert.equal(HEX_CELLS.filter(c=>Math.max(Math.abs(c.q),Math.abs(c.r),Math.abs(c.q+c.r))<=4).length,61);
  for(const c of HEX_CELLS) assert.equal(c.id,`h${c.q+3}-${c.r+3}`);
  assert.deepEqual(cellPosition(CENTER_CELL),{x:GRID_CENTER_X,y:GRID_CENTER_Y});
  assert.equal(MATRIX_EDGES.length,306);
});
test("outer ring legal adjacent to existing core",()=>{
  const state={placements:[{cell:"h7-3"}]} as MatchState;
  assert.ok(legalPlacementCells(state).includes("h8-3"));
  assert.ok(!legalPlacementCells(state).includes("h7-3"));
});
test("both perspectives and all aspect ratios use a uniform fit",()=>{
  assert.ok(Math.abs(MATRIX_WIDTH-707.2)<.001);
  assert.ok(Math.abs(MATRIX_HEIGHT-792.6)<.1);
  for(const c of HEX_CELLS){const a=cellPosition(c.id)!;const b=cellPosition(c.id,true)!;assert.ok(Math.abs(a.x+b.x-2*GRID_CENTER_X)<.00001);assert.ok(Math.abs(a.y+b.y-2*GRID_CENTER_Y)<.00001);}
  for(const [w,h] of [[900,850],[570,570],[370,390],[420,300]]){const f=matrixFit(w,h);assert.ok(MATRIX_VIEW_WIDTH*f.scale<=w+.00001);assert.ok(MATRIX_VIEW_HEIGHT*f.scale<=h+.00001);const p=matrixDisplayPoint({x:GRID_CENTER_X,y:GRID_CENTER_Y},w,h);assert.ok(Math.abs(p.x-w/2)<.00001&&Math.abs(p.y-h/2)<.00001);}
});

test("portrait fit uses actual two-dimensional obstacles and retains the largest clear scale",()=>{
  for(const [width,height] of [[308,284],[348,440],[378,560],[378,630],[418,648],[586,614]]){
    const base=Math.min(width*.12,height*.073);
    const card=Math.min(width*.145,height*.085,(width*.48-5-.8*(width*.48-base*2.08-5))/2.06,(height*.33-5-.8*(height*.33-base*2.28-5))/2.24);
    const e=width*.02,hand=height*.17,stack=card*4.32,character=card*2.32;
    const obstacles=[{left:e,top:hand,right:e+card*2.06,bottom:hand+stack},
      {left:width-e-card*3.12,top:hand,right:width-e,bottom:hand+character},
      {left:width-e-card*2.06,top:height-hand-stack,right:width-e,bottom:height-hand},
      {left:e,top:height-hand-character,right:e+card*3.12,bottom:height-hand}];
    const max=matrixFit(width*.96,height*.66).scale;
    assert.equal(portraitMatrixScale(width,height,[],obstacles),max);
    for(const {id} of HEX_CELLS){
      const scale=portraitMatrixScale(width,height,[id],obstacles);
      assert.ok(scale>0&&scale<=max+1e-9);
      for(const opposite of [false,true]){
        const point=cellPosition(id,opposite)!;
        const x=(point.x-GRID_CENTER_X)*scale+width/2,y=(point.y-GRID_CENTER_Y)*scale+height/2;
        const vertices=Array.from({length:6},(_,i)=>({x:x+HEX_RADIUS*scale*Math.cos(i*Math.PI/3),y:y+HEX_RADIUS*scale*Math.sin(i*Math.PI/3)}));
        for(const o of obstacles){
          const rect=[{x:o.left,y:o.top},{x:o.right,y:o.top},{x:o.right,y:o.bottom},{x:o.left,y:o.bottom}];
          const axes=[{x:1,y:0},{x:0,y:1},{x:Math.sqrt(3)/2,y:.5},{x:Math.sqrt(3)/2,y:-.5}];
          assert.ok(axes.some(a=>{
            const h=vertices.map(v=>v.x*a.x+v.y*a.y),r=rect.map(v=>v.x*a.x+v.y*a.y);
            return Math.max(...h)<Math.min(...r)||Math.max(...r)<Math.min(...h);
          }),id+" intersects a card group");
        }
      }
    }
  }
});
test("a diagonally separated hex does not shrink the entire matrix",()=>{
 const w=400,h=600,full=matrixFit(w*.96,h*.66).scale;
 const obstacles=[{left:0,top:0,right:90,bottom:190},{left:310,top:410,right:400,bottom:600}];
 const id=HEX_CELLS.find(c=>c.q===5&&c.r===-5)!.id;
 assert.equal(portraitMatrixScale(w,h,[id],obstacles),full);
});
