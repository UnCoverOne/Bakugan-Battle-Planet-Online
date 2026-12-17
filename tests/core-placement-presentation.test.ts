import assert from "node:assert/strict";
import test from "node:test";
import {readFileSync,existsSync} from "node:fs";
import {STARTER_DECKS,makePlayer} from "../lib/data";
import {CENTER_CELL,HEX_CELLS,beginCorePlacement,cloneMatch,createMatch,legalPlacementCells,placeCore,redactForPlayer,setReady} from "../lib/game";
import {captureCoreReturns,legalCoreReturnCells,pendingCoreReturnsForPlayer,placeCoreOrReturnCore} from "../lib/coreReturns";
import {placementView,placementSlots,placementRemaining,placementCanSubmit,placementPrompt,placementSnapshotIsAdjacent} from "../components/gameplay/corePlacementState";
import {CORE_PLACEMENT_CAMERA,placementCameraScale,placementCameraBounds,placementCellAtPoint} from "../components/gameplay/corePlacementLayout";
import {cellPosition,hexVertices,matrixDisplayPoint} from "../components/gameplay/hideMatrixGeometry";
import {CORE_BACK_ART,corePlacementMovements} from "../components/gameplay/corePlacementMovements";
import {AnimationScheduler} from "../components/gameplay/animation/core/scheduler";

const setup=()=>{
  const a=makePlayer("a","Dan",STARTER_DECKS[0]),b=makePlayer("b","Magnus",STARTER_DECKS[1]);
  return beginCorePlacement(setReady(setReady(createMatch("PLACEMENT","bo1",[a,b]),"a"),"b"),Number.POSITIVE_INFINITY);
};
const complete=()=>{
  let match=setup();
  while(match.phase==="placement"){
    const view=placementView(match,match.priority)!;
    match=placeCore(match,view.actorId,view.items[0].core.id,view.legalCells[0]);
  }
  return match;
};

test("initial placement uses existing legal cells, alternating priority and the twelve-Core handover",()=>{
  let match=setup();
  const first=match.priority,other=match.players.find(p=>p.id!==first)!.id;
  assert.deepEqual(placementView(match,first)?.legalCells,[CENTER_CELL]);
  const startView=placementView(match,first)!;
  const keys=placementSlots([],startView,match);
  assert.equal(keys.length,6);
  assert.equal(placementCanSubmit(startView,startView.items[0].key,CENTER_CELL),true);
  assert.equal(placementCanSubmit(placementView(match,other),placementView(match,other)!.items[0].key,CENTER_CELL),false);
  assert.equal(placementCanSubmit(startView,startView.items[0].key,HEX_CELLS.find(c=>c.id!==CENTER_CELL)!.id),false);
  assert.equal(placementPrompt(startView,match,startView.items[0].key,false),"Place your BakuCore in the centre.");
  match=placeCore(match,first,startView.items[0].core.id,CENTER_CELL);
  assert.equal(match.priority,other);
  const waiting=placementView(match,first)!;
  assert.deepEqual(placementSlots(keys,waiting,match),keys);
  assert.equal(waiting.items.length,5);assert.equal(placementRemaining(match,first),5);
  assert.equal(waiting.items.some(item=>item.key===keys[0]),false);
  while(match.phase==="placement"){
    const view=placementView(match,match.priority)!;
    match=placeCore(match,view.actorId,view.items[0].core.id,view.legalCells[0]);
  }
  assert.equal(match.placements.length,12);assert.equal(match.phase,"draw");assert.equal(match.turn,1);
  assert.equal(match.startingPlayer,match.placements.at(-1)?.playerId);
  assert.equal(placementView(match,first),null);
});

test("reconnect reconstructs the six opening slots from physical local instances",()=>{
  let match=setup();const viewer=match.priority;
  const original=placementSlots([],placementView(match,viewer)!,match);
  const source=placementView(match,viewer)!.items[3];
  match=placeCore(match,viewer,source.core.id,CENTER_CELL);
  const projected=redactForPlayer(match,viewer);
  const next=placementView(projected,viewer)!;
  assert.deepEqual(placementSlots([],next,projected),original);
  assert.equal(next.items.some(item=>item.key===source.key),false);
  assert.equal(placementRemaining(projected,match.priority),6);
});

test("camera range is configurable and every occupied/legal hex remains completely visible",()=>{
  assert.equal(CORE_PLACEMENT_CAMERA.maximumScale,1.4);
  const sizes=[[320,180],[390,420],[844,160],[768,800],[1440,480]];
  const config={...CORE_PLACEMENT_CAMERA,minimumScale:1.04,maximumScale:1.14};
  assert.ok(placementCameraScale({width:390,height:420,cells:[CENTER_CELL]},config)>=1.04);
  assert.ok(placementCameraScale({width:390,height:420,cells:[CENTER_CELL]},config)<=1.14);
  let match=setup();
  while(match.phase==="placement"){
    const cells=[...match.placements.map(p=>p.cell),...legalPlacementCells(match)];
    for(const [width,height] of sizes)for(const opposite of [false,true]){
      const input={width,height,cells,opposite};
      const zoom=placementCameraScale(input);
      assert.ok(zoom>=1&&zoom<=CORE_PLACEMENT_CAMERA.maximumScale);
      assert.ok(zoom<=placementCameraBounds(input).safe+1e-8);
      for(const cell of cells)for(const vertex of hexVertices(cellPosition(cell,opposite)!.x,cellPosition(cell,opposite)!.y)){
        const p=matrixDisplayPoint(vertex,width,height);
        const x=width/2+(p.x-width/2)*zoom,y=height/2+(p.y-height/2)*zoom;
        assert.ok(x>=-1e-6&&x<=width+1e-6&&y>=-1e-6&&y<=height+1e-6,"legal hex "+cell+" must fit");
      }
    }
    const view=placementView(match,match.priority)!;
    match=placeCore(match,view.actorId,view.items[0].core.id,view.legalCells.at(-1)!);
  }
  assert.equal(placementCameraScale({width:0,height:390,cells:[CENTER_CELL]}),1);
});

test("hex hit testing preserves canonical IDs from both perspectives and rejects outside cells",()=>{
  const other=HEX_CELLS.find(c=>c.q===1&&c.r===0)!.id;
  for(const opposite of [false,true]){
    const center=cellPosition(CENTER_CELL,opposite)!;
    const target=cellPosition(other,opposite)!;
    assert.equal(placementCellAtPoint(center,[CENTER_CELL,other],opposite),CENTER_CELL);
    assert.equal(placementCellAtPoint(target,[CENTER_CELL,other],opposite),other);
    assert.equal(placementCellAtPoint(target,[CENTER_CELL],opposite),"");
    assert.equal(placementCellAtPoint({x:-100,y:-100},[CENTER_CELL,other],opposite),"");
  }
});

test("placement movements are authoritative and opponent artwork stays face-down",()=>{
  const before=setup(),viewer=before.priority,opponent=before.players.find(p=>p.id!==viewer)!.id;
  const item=placementView(before,viewer)!.items[0];
  const after=placeCore(before,viewer,item.core.id,CENTER_CELL);
  const own=corePlacementMovements(before,after,viewer,"live");
  assert.equal(own.length,1);assert.equal(own[0].from.kind,"rail");
  assert.equal(own[0].sourceArt,item.core.art);
  assert.equal(own[0].destinationArt,CORE_BACK_ART[item.core.type]);
  const remote=corePlacementMovements(redactForPlayer(before,opponent),redactForPlayer(after,opponent),opponent,"live");
  assert.equal(remote.length,1);assert.equal(remote[0].from.kind,"player");
  assert.equal(remote[0].sourceArt,CORE_BACK_ART[item.core.type]);assert.equal(remote[0].itemKey,undefined);
  assert.deepEqual(corePlacementMovements(before,before,viewer,"live"),[]);
  assert.deepEqual(corePlacementMovements(before,{...after,version:after.version+1},viewer,"live"),[]);
  assert.equal(placementSnapshotIsAdjacent(before,{...after,version:after.version+1},"replay"),true);
});

test("returns release held Cores to fixed local slots and preserve the original owner",()=>{
  const before=complete(),holder=before.players[0],opponent=before.players[1],bakugan=holder.bakugan[0];
  const held=before.placements.filter(p=>p.playerId===opponent.id).slice(0,2);
  bakugan.open=true;bakugan.heldCoreCells=held.map(p=>p.cell);
  for(const p of held)p.attachedTo=bakugan.id;
  const detached=cloneMatch(before);detached.version+=1;detached.phase="endPlay";
  detached.players[0].bakugan[0].open=false;detached.players[0].bakugan[0].heldCoreCells=[];
  for(const p of detached.placements)if(held.some(h=>h.core.id===p.core.id))delete p.attachedTo;
  const pending=captureCoreReturns(before,detached),view=placementView(pending,holder.id)!;
  assert.equal(view.mode,"return");assert.equal(view.items.length,2);
  assert.ok(view.items.every(item=>item.ownerId===opponent.id&&item.placerId===holder.id));
  const slots=placementSlots([],view,pending);
  const release=corePlacementMovements(before,pending,holder.id,"live");
  assert.equal(release.length,2);assert.ok(release.every(m=>m.from.kind==="held"&&m.to.kind==="rail"));
  const item=view.items[1],destination=legalCoreReturnCells(pending)[0];
  const returned=placeCoreOrReturnCore(pending,holder.id,item.core.id,destination);
  assert.equal(returned.placements.find(p=>p.cell===destination)?.playerId,opponent.id);
  const next=placementView(returned,holder.id)!;
  assert.deepEqual(placementSlots(slots,next,returned),slots);
  assert.equal(next.items.length,1);assert.equal(next.items[0].key,slots[0]);
  const movement=corePlacementMovements(redactForPlayer(pending,holder.id),redactForPlayer(returned,holder.id),holder.id,"live");
  assert.equal(movement.length,1);assert.equal(movement[0].itemKey,item.key);
  assert.equal(movement[0].destinationArt,CORE_BACK_ART[item.core.type]);
  assert.equal(pendingCoreReturnsForPlayer(returned,holder.id).length,1);
  const last=placeCoreOrReturnCore(returned,holder.id,next.items[0].core.id,next.legalCells[0]);
  assert.equal(last.phase,"endPlay");assert.equal(placementView(last,holder.id),null);
});

test("placement movement resources coexist with other physical and progression animations",()=>{
  const scheduler=new AnimationScheduler<string>(),settled:string[]=[];
  scheduler.advance(0);
  const add=(id:string,resource:string)=>scheduler.add({id,resource,duration:400,payload:id,settle:reason=>settled.push(id+":"+reason)});
  add("card","physical:card");add("release","placement:piece:a");add("other","placement:piece:b");
  add("placed","placement:piece:a");add("camera","placement:camera");
  assert.deepEqual(settled,["release:superseded"]);
  assert.deepEqual(scheduler.frames().map(f=>f.id),["card","other","placed","camera"]);
});

test("loaded Discard pile faces inherit parent visibility during core placement",()=>{
  const read=(name:string)=>readFileSync(new URL("../components/gameplay/"+name,import.meta.url),"utf8");
  const board=read("GameScreen.tsx"),css=read("GameScreen.module.css");
  // An explicit 'visible' on a child overrides an ancestor's visibility:hidden.
  // Loaded artwork must therefore inherit the zone-group visibility instead.
  assert.match(board,/visibility:ready\?undefined:"hidden"/);
  assert.doesNotMatch(board,/visibility:ready\?"visible":"hidden"/);
  assert.match(board,/data-zone-group="play-area-cards"/);
  assert.match(css,/\[data-core-placement-mode\][^\n]*\[data-zone-group="play-area-cards"\][^\n]*visibility:hidden/);
});

test("one board owns placement interactions and obsolete full-screen files are retired",()=>{
  const read=(name:string)=>readFileSync(new URL("../components/gameplay/"+name,import.meta.url),"utf8");
  for(const path of ["CorePlacementLayer.tsx","CorePlacementLayer.module.css","CoreReturnPlacementLayer.tsx","CorePlacementMatrix.tsx","MatrixPlacementCell.tsx"]){
    assert.equal(existsSync(new URL("../components/gameplay/"+path,import.meta.url)),false,path);
  }
  const client=read("GameplayClient.tsx"),layer=read("BakuCoreLayer.tsx"),rail=read("CorePlacementRail.tsx"),controller=read("useCorePlacement.ts"),camera=read("CorePlacementCamera.tsx"),motion=read("CorePlacementMotion.tsx");
  assert.equal((client.match(/<GameScreen\b/g)??[]).length,1);
  assert.match(client,/submitMatchAction\("place",\{coreId,cell\}\)/);
  assert.match(controller,/live\.match\?\.version!==snapshot\.match\.version/);
  assert.match(layer,/cellPolygon\(cell,oppositePerspective\)/);
  assert.match(layer,/<CorePlacementRail/);
  assert.match(rail,/setPointerCapture/);assert.match(rail,/placementCellAtPoint/);
  assert.match(camera,/if\(locked\|\|matrixPress\.current!==null\)\{stop\(\);return;\}/);
  assert.match(camera,/runtime\.schedule/);assert.match(motion,/dispatchPresentation\(runtime,coreMovementDefinition/);
  assert.doesNotMatch(camera,/wheel|onPointer|setTimeout|touchmove/);
  assert.match(camera,/matrixPress\.current=event\.pointerId/);
  assert.match(read("TurnProgressTracker.tsx"),/role="progressbar"/);
  assert.match(read("cardPreviewController.ts"),/placementItems\(match,viewer\)/);
  const replay=readFileSync(new URL("../components/replay/ReplayBattlefield.tsx",import.meta.url),"utf8");
  assert.match(replay,/useCorePlacement\(match,playerId,\{[\s\S]*readOnly:!testInput[\s\S]*type:"PLACE_CORE"[\s\S]*\}\)/);
});

test("ability transfers follow public cells and never duplicate a rolling transfer",()=>{
  const before=complete(),after=cloneMatch(before),cell=after.placements[0].cell;
  after.version++;
  after.placements[0].attachedTo=after.players[0].bakugan[0].id;
  after.placements[0].revealed=true;
  const [take]=corePlacementMovements(before,after,"a","live");
  assert.equal(take.kind,"transfer");
  assert.equal(take.from.kind,"field");
  assert.equal(take.sourceArt,CORE_BACK_ART[before.placements[0].core.type]);
  assert.equal(take.to.kind,"held");
  assert.equal(take.destinationArt,after.placements[0].core.art);
  assert.deepEqual(corePlacementMovements(before,after,"a","live",[cell]),[]);
  const swapped=cloneMatch(after);
  swapped.version++;
  swapped.placements[0].attachedTo=after.players[1].bakugan[0].id;
  const [swap]=corePlacementMovements(after,swapped,"a","replay");
  assert.equal(swap.from.kind,"held");
  assert.equal(swap.to.kind,"held");
  const released=cloneMatch(before);
  released.version=swapped.version+1;
  const [release]=corePlacementMovements(swapped,released,"a","live");
  assert.equal(release.to.kind,"field");
  assert.equal(release.destinationArt,take.sourceArt);
  assert.deepEqual(corePlacementMovements(before,released,"a","live"),[]);
});

test("placement rail measures Context and actual inventory clearance",()=>{
 const read=(name:string)=>readFileSync(new URL("../components/gameplay/"+name,import.meta.url),"utf8");
 const rail=read("CorePlacementRail.tsx"),css=read("CorePlacementRail.module.css"),matrix=read("HideMatrix.module.css");
 assert.match(rail,/b.bottom-c.top/);
 assert.match(rail,/offset\+rail.offsetHeight\+6/);
 assert.match(css,/bottom:var\(--placement-rail-bottom,4px\)/);
 assert.match(css,/clamp\(44px,calc\(\(100cqw - 31px\) \/ 6\),60px\)/);
 assert.match(matrix,/--placement-matrix-bottom/);
 assert.match(rail,/current.scrolling/);
});
