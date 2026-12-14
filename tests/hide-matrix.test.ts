import assert from "node:assert/strict";
import test from "node:test";
import { HEX_CELLS, CENTER_CELL, HIDE_MATRIX_RADIUS, legalPlacementCells, type MatchState } from "../lib/game";
import { portraitMatrixLimits, HEX_RADIUS, cellPosition, MATRIX_EDGES, MATRIX_WIDTH, MATRIX_HEIGHT, MATRIX_VIEW_WIDTH, MATRIX_VIEW_HEIGHT, matrixFit, matrixDisplayPoint, GRID_CENTER_X, GRID_CENTER_Y } from "../components/gameplay/hideMatrixGeometry";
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

test("portrait fit keeps every occupied hex clear of the mirrored card zones",()=>{
  for(const [width,height] of [[308,284],[348,440],[378,560],[378,630],[418,648],[586,614]]){
    const base=Math.min(width*.12,height*.073);
    const oldStack=width*.48-base*2.08-5,oldCharacter=height*.33-base*2.28-5;
    const card=Math.min(width*.145,height*.085,(width*.48-5-.8*oldStack)/2.06,(height*.33-5-.8*oldCharacter)/2.24);
    const stackX=width*.48-card*2.06;
    const characterY=height*.33-card*2.24;
    assert.ok(card>base, "enlargement must be positive");
    assert.ok(stackX-5>=.8*oldStack-1e-9);
    assert.ok(characterY-5>=.8*oldCharacter-1e-9);
    for(const {id} of HEX_CELLS){
      const limits=portraitMatrixLimits([{cell:id}]);
      const fit=matrixFit(Math.min(width*.96,(stackX-5)*limits["--matrix-stack-fit"],
        (characterY-5)*limits["--matrix-character-fit"]),height*.66);
      for(const opposite of [false,true]){
        const point=cellPosition(id,opposite)!;
        const x=(point.x-GRID_CENTER_X)*fit.scale,y=(point.y-GRID_CENTER_Y)*fit.scale;
        const radius=HEX_RADIUS*fit.scale;
        for(const sign of [-1,1]){
          assert.ok(sign*x+radius<stackX || sign*y+radius<height*.33-card*4.32,id);
          assert.ok(sign*y+radius<characterY || -sign*x+radius<width*.48-card*3.12,id);
        }
      }
    }
  }
});
