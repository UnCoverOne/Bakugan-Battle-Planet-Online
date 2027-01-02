import {expect,test,type Page} from "@playwright/test";
import {execFileSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import type {ReplayTestCheckpoint,ReplayTestReference} from "../../lib/testing/replay-checkpoint";
import type {CardAuthoringBundle} from "../../lib/content/card-authoring";

import {hydrateAdministrator} from "./fixtures/admin-hydration";
test("administrator test opening is deterministic and independent on each viewport",async({page,context,baseURL},testInfo)=>{
 test.setTimeout(100000);
 await context.addCookies([{name:"bbp_session",value:"control-center-local-fixture",url:baseURL!}]);
 await hydrateAdministrator(page);
 const forbidden:string[]=[];
 page.on("request",request=>{if(request.method()!=="GET"&&/\/api\/(?:game|match|lobby|replays?|ranked)(?:\/|\?|$)/.test(request.url()))forbidden.push(request.url());});
 await page.goto("/admin?tab=testing");
 const navigation=page.getByRole("navigation",{name:"Administrator sections"});
 await expect(navigation.getByRole("link")).toHaveCount(7,{timeout:30000});
 await expect(navigation.getByRole("link",{name:"Testing",exact:true})).toHaveAttribute("aria-current","page");
 await expect.poll(async()=>{const rects=await navigation.getByRole("link").evaluateAll(els=>els.map(el=>{const r=el.getBoundingClientRect();return {x:r.x,y:r.y,right:r.right,width:r.width};}));return rects.filter(r=>r.width<=0||r.x<0||r.right>page.viewportSize()!.width+1||Math.abs(r.y-rects[0].y)>=1);}).toEqual([]);
 const liveBefore=await page.evaluate(()=>[localStorage.getItem("bbp-active-match-v1"),localStorage.getItem("bbp-player-id")]);
 await page.getByRole("link",{name:"Open test",exact:true}).click();
 const workspace=page.getByRole("region",{name:"Gameplay testing workspace"});
 const session=workspace.locator("[data-test-session]");
 const board=workspace.getByLabel("Game play area",{exact:true});
 await expect(board).toBeVisible({timeout:45000});
 await expect(session).toHaveAttribute("data-test-fingerprint",/^[0-9a-f]{16}$/);
 const fingerprint=await session.getAttribute("data-test-fingerprint"),id=await session.getAttribute("data-test-session");
 const rect=await board.boundingBox(),header=await workspace.locator(":scope > header").boundingBox(),footer=await workspace.locator(":scope > footer").boundingBox();
 expect(rect).not.toBeNull();expect(rect!.x).toBeGreaterThanOrEqual(-1);expect(rect!.x+rect!.width).toBeLessThanOrEqual(page.viewportSize()!.width+1);
 expect(rect!.y).toBeGreaterThanOrEqual(header!.y+header!.height-1);expect(rect!.y+rect!.height).toBeLessThanOrEqual(footer!.y+1);
 await expect(workspace.getByText("Step 0 / 0 · A",{exact:true})).toBeVisible();
 await workspace.getByRole("button",{name:"Switch player perspective"}).click();
 await expect(session).toHaveAttribute("data-test-perspective","test-b");
 await workspace.getByRole("button",{name:"Reset test opening"}).click();
 await expect(workspace.getByRole("button",{name:"Reset test opening"})).toBeEnabled({timeout:45000});
 await expect(board).toBeVisible({timeout:45000});
 await expect(session).toHaveAttribute("data-test-fingerprint",fingerprint!);
 await expect(session).toHaveAttribute("data-test-session",id!);
 await page.reload();
 await expect(board).toBeVisible({timeout:45000});
 await expect(session).toHaveAttribute("data-test-session",id!);
 await expect(session).toHaveAttribute("data-test-fingerprint",fingerprint!);
 expect(await page.evaluate(()=>[localStorage.getItem("bbp-active-match-v1"),localStorage.getItem("bbp-player-id")])).toEqual(liveBefore);
 expect(forbidden).toEqual([]);
 await testInfo.attach("testing-"+testInfo.project.name,{body:await page.screenshot(),contentType:"image/png"});
 await workspace.getByRole("link",{name:"Return to Testing"}).click();
 await expect(page.getByRole("link",{name:"Resume",exact:true})).toBeVisible();
 await page.getByRole("link",{name:"Resume",exact:true}).click();
 await expect(session).toHaveAttribute("data-test-session",id!,{timeout:45000});
});
test("testing uses the regular match HUD, logical countdown and native Draw action",async({page,context,baseURL})=>{
 test.setTimeout(100000);
 await context.addCookies([{name:"bbp_session",value:"control-center-local-fixture",url:baseURL!}]);
 await hydrateAdministrator(page);
 const forbidden:string[]=[];
 page.on("request",request=>{if(request.method()!=="GET"&&/\/api\/(?:game|match|lobby|replays?|ranked)(?:\/|\?|$)/.test(request.url()))forbidden.push(request.url());});
 await page.goto("/admin/testing");
 const workspace=page.getByRole("region",{name:"Gameplay testing workspace"});
 const board=workspace.getByLabel("Game play area",{exact:true});
 await expect(board).toBeVisible({timeout:45000});
 const hud=workspace.locator("[data-test-hud]");
 await expect(hud).toBeVisible();
 await expect(hud.locator('[data-hud-region="player"]')).toBeVisible();
 await expect(hud.locator('[data-hud-region="opponent"]')).toBeVisible();
 // Testing-specific chrome must not paint full-width bars behind the shared
 // match HUD. Its neutral screen covers the HUD, without expanding the mat.
 const surround=await workspace.evaluate(root=>{
   const screen=root.querySelector<HTMLElement>('[data-presentation-mode="replay"]')!;
   const hud=root.querySelector<HTMLElement>('[data-test-hud]')!;
   const board=screen.querySelector<HTMLElement>('[data-gameplay-surface="true"]')!;
   const header=root.querySelector<HTMLElement>(":scope > header")!;
   const footer=root.querySelector<HTMLElement>(":scope > footer")!;
   const s=screen.getBoundingClientRect(),h=hud.getBoundingClientRect(),b=board.getBoundingClientRect();
   const styles=getComputedStyle(screen);
   const clear=(element:HTMLElement)=>getComputedStyle(element).backgroundColor==="rgba(0, 0, 0, 0)";
   return {sameSurround:getComputedStyle(root).backgroundColor===styles.backgroundColor,
     headerClear:clear(header),footerClear:clear(footer),hudClear:clear(hud),
     headerEdge:getComputedStyle(header).borderBottomColor,footerEdge:getComputedStyle(footer).borderTopColor,
     screenAligned:Math.abs(s.top-h.top)<=1&&Math.abs(s.bottom-h.bottom)<=1,
     boardReserved:b.top>=s.top+parseFloat(styles.paddingTop)-1&&b.bottom<=s.bottom-parseFloat(styles.paddingBottom)+1};
 });
 expect(surround).toEqual({sameSurround:true,headerClear:true,footerClear:true,hudClear:true,
   headerEdge:"rgba(0, 0, 0, 0)",footerEdge:"rgba(0, 0, 0, 0)",screenAligned:true,boardReserved:true});
 const geometry=await hud.evaluate(root=>{
   const frame=root.getBoundingClientRect();
   const region=(name:string)=>root.querySelector('[data-hud-region="'+name+'"]')!;
   const gap=(name:string,top:boolean)=>{
     const rect=region(name).getBoundingClientRect();
     return top?rect.top-frame.top:frame.bottom-rect.bottom;
   };
   const action=region("action"),progression=region("progression");
   return {stacked:root.getAttribute("data-hud-layout")==="portrait",
     compact:root.getAttribute("data-hud-density")==="compact",
     narrowTracker:root.hasAttribute("data-hud-narrow-tracker"),
     players:[gap("opponent",true),gap("player",false)],
     actionHeight:action.getBoundingClientRect().height,progressionHeight:progression.getBoundingClientRect().height,
     playerHeight:region("player").getBoundingClientRect().height,
     background:getComputedStyle(action).backgroundColor,border:getComputedStyle(action).borderTopWidth};
 });
 expect(geometry.background).not.toBe("rgba(0, 0, 0, 0)");
 expect(geometry.border).toBe("1px");
 expect(geometry.actionHeight).toBe(geometry.compact?46:56);
 expect(geometry.playerHeight).toBe(geometry.compact?44:48);
 expect(geometry.progressionHeight).toBe(geometry.stacked&&!geometry.narrowTracker?56:64);
 if(!geometry.stacked){
   const edge=geometry.compact?4:6;
   expect(geometry.players).toEqual([edge,edge]);
   // Testing omits the live-only menu/chat utilities.
   await expect(hud.locator('[data-hud-region="upper"]')).toHaveCount(0);
 }
 const contextHud=workspace.locator('[data-hud-region="context"]');
 await expect(contextHud).toHaveCSS("pointer-events","none");
 await expect(hud.locator('[data-action="draw-card"]')).toHaveCSS("height","44px");

 await expect(hud.locator('[data-clock-source="logical"] strong')).toHaveText(/^\d{2}:\d{2}$/);
 await expect(hud.locator('[data-action="draw-card"]')).toBeVisible();
 const session=workspace.locator("[data-test-session]");
 await hud.locator('[data-action="draw-card"]').click();
 await expect(session).toHaveAttribute("data-test-node","1",{timeout:45000});
 await workspace.getByRole("button",{name:"Switch player perspective"}).click();
 await expect(session).toHaveAttribute("data-test-perspective","test-b");
 await expect(hud.locator('[data-action="draw-card"]')).toBeVisible();
 await hud.locator('[data-action="draw-card"]').click();
 await expect(session).toHaveAttribute("data-test-phase","energize",{timeout:45000});
 await expect.poll(()=>workspace.evaluate(root=>{
   const player=root.querySelector('[data-zone-kind="hand"][data-zone-owner="player"]')?.getBoundingClientRect();
   const opponent=root.querySelector('[data-zone-kind="hand"][data-zone-owner="opponent"]')?.getBoundingClientRect();
   const action=root.querySelector('[data-hud-region="action"]')?.getBoundingClientRect();
   const progression=root.querySelector('[data-hud-region="progression"]')?.getBoundingClientRect();
   if(!player||!opponent||!action||!progression)return false;
   return Math.abs(player.bottom-action.top)<1&&Math.abs(opponent.top-progression.bottom)<1;
 })).toBe(true);
 const card=workspace.locator('[data-zone-owner="player"] [data-hand-drag-source=true]').last();
 await expect(card).toBeVisible();
 if(!test.info().project.use.hasTouch){
   const face=card.locator("[data-hand-card-surface]");
   await expect(face).toHaveCSS("transition-duration","0.15s, 0.15s, 0.1s, 0.15s");
   const initial=await face.evaluate(el=>getComputedStyle(el).transform);
   await card.hover();
   await expect.poll(()=>face.evaluate(el=>getComputedStyle(el).transform)).not.toBe(initial);
   await expect(workspace.locator('[data-card-preview-visible=true]')).toBeVisible();
 }
 await card.dragTo(workspace.locator('[data-zone-kind="energy"][data-zone-owner="player"]'));
 await expect(session).toHaveAttribute("data-test-node","3");
 expect(forbidden).toEqual([]);
});

test("direct testing route denies unauthenticated access",async({page})=>{
 await page.goto("/admin/testing");
 await expect(page).not.toHaveURL(/\/admin\/testing\/?$/);
 await expect(page.locator("[data-testing-workspace]")).toHaveCount(0);
});


test("scenario setup applies and saves a validated custom checkpoint",async({page,context,baseURL})=>{
 test.setTimeout(100000);
 await context.addCookies([{name:"bbp_session",value:"control-center-local-fixture",url:baseURL!}]);await hydrateAdministrator(page);
 await page.goto("/admin?tab=testing");await page.getByRole("link",{name:"New scenario",exact:true}).click();
 const workspace=page.getByRole("region",{name:"Gameplay testing workspace"}),setup=workspace.getByRole("dialog",{name:"Scenario setup"});
 await expect(setup).toBeVisible({timeout:45000});
 await setup.getByRole("textbox",{name:"Scenario name"}).fill("Power checkpoint");
 const turn=setup.getByRole("spinbutton",{name:"Turn",exact:true});
 await expect(turn).toHaveAttribute("min","1");
 const initialTurn=await turn.inputValue();
 await turn.fill("0");
 await turn.blur();
 await expect(turn).toHaveValue(initialTurn);
 await expect(workspace.locator(":scope > header h1")).toHaveText("Standard match");
 await setup.getByRole("spinbutton",{name:"Turn",exact:true}).fill("4");
 await setup.getByRole("combobox",{name:"Phase",exact:true}).selectOption("power");
 await setup.getByRole("button",{name:"Players",exact:true}).click();
 await setup.getByRole("spinbutton",{name:"Floating Energy",exact:true}).fill("6");
 await setup.getByRole("button",{name:"Apply setup"}).click();
 await expect(workspace.locator(":scope > header h1")).toHaveText("Power checkpoint",{timeout:45000});
 await expect(workspace.getByRole("button",{name:"Save scenario",exact:true})).toBeEnabled();
 await setup.getByRole("button",{name:"Close setup"}).click();
 await expect(workspace.getByLabel("Brawl Preview",{exact:true})).toBeVisible();
 await workspace.getByRole("button",{name:"Save scenario",exact:true}).click();
 await expect(workspace.getByRole("status").filter({hasText:"Scenario saved."})).toBeVisible();
 const fingerprint=await workspace.locator("[data-test-session]").getAttribute("data-test-fingerprint");
 await page.reload();await expect(workspace.locator("[data-test-session]")).toHaveAttribute("data-test-fingerprint",fingerprint!,{timeout:45000});
 await workspace.getByRole("link",{name:"Return to Testing"}).click();
 await expect(page.getByRole("link",{name:"Open Power checkpoint",exact:true})).toBeVisible();
 await page.getByRole("link",{name:"Open Power checkpoint",exact:true}).click();
 await expect(workspace.getByLabel("Game play area",{exact:true})).toBeVisible({timeout:45000});
 await expect(workspace.locator("[data-test-session]")).toHaveAttribute("data-test-fingerprint",fingerprint!);
 await expect(workspace.locator(":scope > header h1")).toHaveText("Power checkpoint");
});

test("interactive test commands, checkpoints, branches and recovery work at each viewport",async({page,context,baseURL})=>{
 test.setTimeout(120000);
 await context.addCookies([{name:"bbp_session",value:"control-center-local-fixture",url:baseURL!}]);await hydrateAdministrator(page);
 const forbidden:string[]=[];page.on("request",r=>{if(r.method()!=="GET"&&["game","match","lobby","replay","ranked"].includes(new URL(r.url()).pathname.split("/")[2]??""))forbidden.push(r.url());});
 await page.goto("/admin/testing");
 const workspace=page.getByRole("region",{name:"Gameplay testing workspace"}),session=workspace.locator("[data-test-session]");
 await expect(session).toHaveAttribute("data-test-node","0",{timeout:45000});
 const opening=await session.getAttribute("data-test-fingerprint");
 const live=await page.evaluate(()=>[localStorage.getItem("bbp-active-match-v1"),localStorage.getItem("bbp-player-id")]);
 await workspace.locator('[data-action="draw-card"]').click();
 await expect(session).toHaveAttribute("data-test-node","1",{timeout:45000});
 await workspace.getByRole("button",{name:"Switch player perspective"}).click();
 await workspace.locator('[data-action="draw-card"]').click();
 await expect(session).toHaveAttribute("data-test-phase","energize",{timeout:45000});
 await workspace.locator('[data-action="skip-energize"]').click();
 await expect(session).toHaveAttribute("data-test-node","3",{timeout:45000});
 const firstBranch=await session.getAttribute("data-test-fingerprint");
 await workspace.getByRole("button",{name:"Test timeline",exact:true}).click();
 const timeline=workspace.getByRole("dialog",{name:"Test timeline"});
 await timeline.getByRole("textbox",{name:"Checkpoint name"}).fill("Skip Energy");
 await timeline.getByRole("button",{name:"Save",exact:true}).click();
 await expect(timeline.getByText("Skip Energy",{exact:true})).toBeVisible();
 await workspace.getByRole("button",{name:"Previous test step"}).click();
 await expect(session).toHaveAttribute("data-test-node","2");
 await timeline.getByRole("button",{name:"Close timeline"}).click();
 await workspace.locator('[data-zone-kind="hand"][data-zone-owner="player"] [data-hand-drag-source=true]').last().click();
 await workspace.locator('[data-action="energize-card"]').click();
 await expect(session).toHaveAttribute("data-test-node","4",{timeout:45000});
 const secondBranch=await session.getAttribute("data-test-fingerprint");expect(secondBranch).not.toEqual(firstBranch);
 await page.reload();await expect(session).toHaveAttribute("data-test-node","4",{timeout:45000});
 await expect(session).toHaveAttribute("data-test-fingerprint",secondBranch!);
 await workspace.getByRole("button",{name:"Test timeline",exact:true}).click();
 await timeline.getByRole("button",{name:"Go to step 3",exact:true}).click();
 await expect(session).toHaveAttribute("data-test-fingerprint",firstBranch!);
 await workspace.getByRole("button",{name:"Reset test opening",exact:true}).click();
 await expect(session).toHaveAttribute("data-test-fingerprint",opening!);
 await expect(timeline.getByRole("button",{name:"Go to step 4",exact:true})).toBeVisible();
 await expect(timeline.getByText("Skip Energy",{exact:true})).toBeVisible();
 expect(await page.evaluate(()=>[localStorage.getItem("bbp-active-match-v1"),localStorage.getItem("bbp-player-id")])).toEqual(live);
 expect(forbidden).toEqual([]);
});

async function inspectField(editor: import("@playwright/test").Locator, scope: "match"|"player", field:string) {
 await editor.getByRole("combobox",{name:"Scope",exact:true}).selectOption(scope);
 await editor.getByRole("combobox",{name:"Field",exact:true}).selectOption(field);
 return editor.getByRole("textbox",{name:"JSON value"});
}
async function stageField(editor: import("@playwright/test").Locator, scope:"match"|"player", field:string, value:string){
 const input=await inspectField(editor,scope,field);
 await input.fill(value);
 await editor.getByRole("button",{name:"Stage JSON edit"}).click();
}

test("paused administrator edits preserve current play, branches and browser recovery",async({page,context,baseURL})=>{
 test.setTimeout(120000);
 await context.addCookies([{name:"bbp_session",value:"control-center-local-fixture",url:baseURL!}]);
 await hydrateAdministrator(page);
 const forbidden:string[]=[];
 page.on("request",request=>{if(request.method()!=="GET"&&new RegExp("/api/(?:game|match|lobby|replays?|ranked)(?:/|[?]|$)").test(request.url()))forbidden.push(request.url());});
 await page.goto("/admin/testing");
 const workspace=page.getByRole("region",{name:"Gameplay testing workspace"});
 const session=workspace.locator("[data-test-session]");
 await expect(session).toHaveAttribute("data-test-node","0",{timeout:45000});
 await workspace.locator('[data-action="draw-card"]').click();
 await expect(session).toHaveAttribute("data-test-node","1",{timeout:45000});
 const afterDraw=await session.getAttribute("data-test-fingerprint");
 await workspace.getByRole("button",{name:"Edit current state"}).click();
 await workspace.getByRole("dialog",{name:"Edit Current State"}).getByRole("button",{name:"Advanced state inspector"}).click();
 const editor=workspace.getByRole("dialog",{name:"Advanced state inspector"});
 await expect(editor).toBeVisible();
 await stageField(editor,"player","energy","7");
 await expect(editor.getByText("1 / 32 operations",{exact:false})).toBeVisible();
 await stageField(editor,"match","pendingDamage","3");
 await expect(editor.getByText("2 / 32 operations",{exact:false})).toBeVisible();
 await editor.getByRole("button",{name:"Apply 2 edits"}).click();
 await expect(session).toHaveAttribute("data-test-node","2",{timeout:45000});
 const firstBranch=await session.getAttribute("data-test-fingerprint");
 expect(firstBranch).not.toEqual(afterDraw);
 await page.reload();
 await expect(session).toHaveAttribute("data-test-node","2",{timeout:45000});
 await expect(session).toHaveAttribute("data-test-fingerprint",firstBranch!);
 await workspace.getByRole("button",{name:"Edit current state"}).click();
 await workspace.getByRole("dialog",{name:"Edit Current State"}).getByRole("button",{name:"Advanced state inspector"}).click();
 await expect(await inspectField(editor,"match","pendingDamage")).toHaveValue("3");
 await expect(await inspectField(editor,"player","energy")).toHaveValue("7");
 await editor.getByRole("button",{name:"Close state editor"}).click();
 await workspace.getByRole("button",{name:"Previous test step"}).click();
 await expect(session).toHaveAttribute("data-test-node","1");
 await expect(session).toHaveAttribute("data-test-fingerprint",afterDraw!);
 await workspace.getByRole("button",{name:"Edit current state"}).click();
 await workspace.getByRole("dialog",{name:"Edit Current State"}).getByRole("button",{name:"Advanced state inspector"}).click();
 await stageField(editor,"player","energy","9");
 await editor.getByRole("button",{name:"Apply 1 edit"}).click();
 await expect(session).toHaveAttribute("data-test-node","3",{timeout:45000});
 await workspace.locator(':scope > footer button[aria-label="Test timeline"]').click();
 const timeline=workspace.getByRole("dialog",{name:"Test timeline"});
 await expect(timeline.getByRole("button",{name:"Go to step 2"})).toBeVisible();
 await expect(timeline.getByRole("button",{name:"Go to step 3"})).toBeVisible();
 await timeline.getByRole("button",{name:"Go to step 2"}).click();
 await expect(session).toHaveAttribute("data-test-fingerprint",firstBranch!);
 expect(forbidden).toEqual([]);
});

test("current state editor overlays the testing board without moving or resizing it",async({page,context,baseURL})=>{
 test.setTimeout(100000);
 await context.addCookies([{name:"bbp_session",value:"control-center-local-fixture",url:baseURL!}]);await hydrateAdministrator(page);
 await page.goto("/admin/testing");
 const workspace=page.getByRole("region",{name:"Gameplay testing workspace"});
 const board=workspace.getByLabel("Game play area",{exact:true});
 await expect(board).toBeVisible({timeout:45000});
 const before=await board.boundingBox();
 expect(before).not.toBeNull();
 const unchanged=async()=>{
  await expect(board).toBeVisible();
  await expect.poll(async()=>{
   const current=await board.boundingBox();
   return current!==null&&(["x","y","width","height"] as const).every(key=>Math.abs(current[key]-before![key])<=1);
  }).toBe(true);
 };
 await workspace.getByRole("button",{name:"Edit current state"}).click();
 const editor=workspace.getByRole("dialog",{name:"Edit Current State"});
 await expect(editor).toBeVisible();
 await expect(workspace.getByRole("button",{name:"Gameplay actions",exact:true})).toHaveCount(0);
 await unchanged();
 await editor.getByRole("button",{name:"Close state editor"}).click();
 await expect(editor).toBeHidden();
 await unchanged();
 await expect(workspace.locator('[data-action="draw-card"]')).toBeEnabled();
});

test("visual state editor supports navigation, deterministic draft review and safe dismissal",async({page,context,baseURL})=>{
 test.setTimeout(100000);
 await context.addCookies([{name:"bbp_session",value:"control-center-local-fixture",url:baseURL!}]);
 await hydrateAdministrator(page);
 await page.goto("/admin/testing");
 const workspace=page.getByRole("region",{name:"Gameplay testing workspace"});
 const session=workspace.locator("[data-test-session]");
 await expect(session).toHaveAttribute("data-test-node","0",{timeout:45000});
 await workspace.getByRole("button",{name:"Edit current state"}).click();
 const launcher=workspace.getByRole("dialog",{name:"Edit Current State"});
 for(const section of ["Match","Players","Cards","Bakugan","Hide Matrix","Effects","Advanced state inspector"]){
   await expect(launcher.getByRole("button",{name:section,exact:true})).toBeVisible();
 }
 await launcher.getByRole("button",{name:"Hide Matrix",exact:true}).click();
 await expect(workspace.locator("[data-test-matrix-editor]")).toBeVisible();
 const hand=workspace.locator('[data-zone-kind="hand"][data-zone-owner="player"]');
 await expect(hand).toBeHidden();
 await workspace.getByRole("button",{name:"Done",exact:true}).click();
 await expect(workspace.locator("[data-test-matrix-editor]")).toHaveCount(0);
 await expect(hand).toBeVisible();
 await workspace.getByRole("button",{name:"Edit current state"}).click();
 await launcher.getByRole("button",{name:"Cards",exact:true}).click();
 const cards=workspace.getByRole("dialog",{name:"Edit Cards",exact:true});
 await expect(cards.getByRole("button",{name:"Add cards",exact:true})).toBeVisible();
 await cards.getByRole("button",{name:"Close state editor"}).click();
 await workspace.getByRole("button",{name:"Edit current state"}).click();
 await launcher.getByRole("button",{name:"Advanced state inspector"}).click();
 const editor=workspace.getByRole("dialog",{name:"Advanced state inspector"});
 await expect(editor.getByRole("textbox",{name:"JSON value"})).toBeVisible();
 await stageField(editor,"match","pendingDamage","2");
 await expect(editor.getByText("1 / 32 operations",{exact:false})).toBeVisible();
 await stageField(editor,"match","pendingDamage","3");
 await expect(editor.getByText("1 / 32 operations",{exact:false})).toBeVisible();
 await expect(editor.getByText(/0 → 3/)).toBeVisible();
 await editor.getByRole("button",{name:"Undo last"}).click();
 await expect(editor.getByText("0 / 32 operations",{exact:false})).toBeVisible();
 await stageField(editor,"match","pendingDamage","4");
 const extent=await editor.boundingBox(),viewport=page.viewportSize()!;
 expect(extent).not.toBeNull();
 expect(extent!.x).toBeGreaterThanOrEqual(-1);
 expect(extent!.x+extent!.width).toBeLessThanOrEqual(viewport.width+1);
 await editor.getByRole("button",{name:"Close state editor"}).click();
 const confirmation=editor.getByRole("alertdialog",{name:"Discard staged edits?"});
 await expect(confirmation).toBeVisible();
 await confirmation.getByRole("button",{name:"Keep editing"}).click();
 await expect(confirmation).toHaveCount(0);
 await expect(editor).toBeVisible();
 await editor.getByRole("button",{name:"Close state editor"}).click();
 await confirmation.getByRole("button",{name:"Discard changes"}).click();
 await expect(editor).toHaveCount(0);
 await expect(session).toHaveAttribute("data-test-node","0");
});

test("rules diagnostics inspect a worker step and pause playback at its breakpoint",async({page,context,baseURL})=>{
 test.setTimeout(100000);
 await context.addCookies([{name:"bbp_session",value:"control-center-local-fixture",url:baseURL!}]);await hydrateAdministrator(page);
 await page.goto("/admin/testing");
 const workspace=page.getByRole("region",{name:"Gameplay testing workspace"});
 const session=workspace.locator("[data-test-session]");
 const diagnosticButton=workspace.getByRole("button",{name:"Rules diagnostics",exact:true});
 const diagnostics=workspace.getByRole("dialog",{name:"Rules diagnostics"});
 await expect(session).toHaveAttribute("data-test-node","0",{timeout:45000});
 await workspace.locator('[data-action="draw-card"]').click();
 await expect(session).toHaveAttribute("data-test-node","1");
 await workspace.getByRole("button",{name:"Switch player perspective"}).click();
 await workspace.locator('[data-action="draw-card"]').click();
 await expect(session).toHaveAttribute("data-test-node","2");
 await diagnosticButton.click();
 await expect(diagnostics).toBeVisible();
 await expect(diagnostics.getByText("DRAW_TURN_CARD",{exact:true})).toHaveCount(2);
 await diagnostics.getByRole("button",{name:"State",exact:true}).click();
 await expect(diagnostics.getByText("Player A",{exact:true})).toBeVisible();
 await diagnostics.getByText("Player A",{exact:true}).click();
 await expect(diagnostics.getByText("hand",{exact:true})).toBeVisible();
 await diagnostics.getByRole("button",{name:"Changes",exact:true}).click();
 await expect(diagnostics.getByText("Compared with step 1",{exact:true})).toBeVisible();
 await expect(diagnostics.getByText("Match / phase",{exact:true})).toBeVisible();
 await diagnostics.getByText("Breakpoints",{exact:true}).click();
 await diagnostics.getByRole("checkbox",{name:"Command completes"}).check();
 await workspace.getByRole("button",{name:"Reset test opening",exact:true}).click();
 await expect(session).toHaveAttribute("data-test-node","0");
 await workspace.getByRole("button",{name:"Play timeline",exact:true}).click();
 await expect(diagnostics.getByRole("status")).toHaveText("Paused · Command completes");
 await expect(session).toHaveAttribute("data-test-node","1");
 await expect(workspace.getByRole("button",{name:"Play timeline",exact:true})).toBeEnabled();
 const panel=await diagnostics.boundingBox();
 expect(panel!.x+panel!.width).toBeLessThanOrEqual(page.viewportSize()!.width+1);
 await diagnostics.getByRole("button",{name:"Close diagnostics",exact:true}).click();
 await expect(diagnostics).toHaveCount(0);
 await expect(diagnosticButton).toBeFocused();
});

type TestingSources = {
 token:string;
 draft:{url:string;entries:[string,string][]};
 fixation:{url:string;entries:[string,string][]};
 aquocrawler:{url:string;entries:[string,string][];checkpoint:ReplayTestCheckpoint};
 replay:{url:string;entries:[string,string][];reference:ReplayTestReference;checkpoint:ReplayTestCheckpoint};
 second:CardAuthoringBundle;
 actionName:string;
};
let sources:TestingSources|undefined;
function testingSources(){
 return sources??=JSON.parse(execFileSync(process.execPath,["--import","tsx",fileURLToPath(new URL("../fixtures/testing-sources.mts",import.meta.url))],{encoding:"utf8",maxBuffer:2*1024*1024})) as TestingSources;
}
async function seedHandoff(page:Page,source:TestingSources["draft"]) {
 await page.addInitScript(entries=>{
  if(sessionStorage.getItem("test-fixture-handoff-installed"))return;
  for(const [key,value] of entries)sessionStorage.setItem(key,value);
  sessionStorage.setItem("test-fixture-handoff-installed","1");
 },source.entries);
 return source.url;
}

test("a draft handoff runs a preset and loads a second unpublished printing",async({page,context,baseURL})=>{
 test.setTimeout(100000);
 await context.addCookies([{name:"bbp_session",value:"control-center-local-fixture",url:baseURL!}]);await hydrateAdministrator(page);
 const {draft,second,actionName}=testingSources();
 const url=await seedHandoff(page,draft);
 await page.addInitScript(()=>{
  const setItem=Storage.prototype.setItem;
  Storage.prototype.setItem=function(key,value){
   if(this===sessionStorage&&key.startsWith("bbp-testing-session-")&&!sessionStorage.getItem("allow-test-recovery"))throw Error("Storage unavailable");
   setItem.call(this,key,value);
  };
 });
 await page.goto(url);
 const workspace=page.getByRole("region",{name:"Gameplay testing workspace"});
 const session=workspace.locator("[data-test-session]");
 await expect(session).toHaveAttribute("data-test-phase","power",{timeout:45000});
 expect(await page.evaluate(key=>sessionStorage.getItem(key),draft.entries[0][0])).not.toBeNull();
 await page.evaluate(()=>sessionStorage.setItem("allow-test-recovery","1"));
 await workspace.getByRole("button",{name:"Draft presets",exact:true}).click();
 const panel=workspace.getByRole("dialog",{name:"Draft presets"});
 await panel.locator("input[type=file]").setInputFiles({name:"flip-review.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(second))});
 await panel.getByRole("button",{name:second.card.displayName,exact:true}).click();
 await panel.getByRole("button",{name:"Apply preset",exact:true}).click();
 await expect(session).toHaveAttribute("data-test-phase","damage",{timeout:45000});
 expect(await page.evaluate(key=>sessionStorage.getItem(key),draft.entries[0][0])).toBeNull();
 await expect(panel.getByRole("button",{name:actionName,exact:true})).toBeVisible();
 await panel.getByRole("button",{name:"Close setup",exact:true}).click();
 await workspace.locator('[data-action="flip-damage"]').click();
 await expect(session).toHaveAttribute("data-test-node","1");
 await expect(workspace.locator('[data-action="play-flip"]')).toBeVisible();
 await page.reload();
 await expect(session).toHaveAttribute("data-test-node","1",{timeout:45000});
});

test("replay checkpoint handoff restores both recorded players and runs a new command",async({page,context,baseURL})=>{
 test.setTimeout(100000);
 await context.addCookies([{name:"bbp_session",value:"control-center-local-fixture",url:baseURL!}]);await hydrateAdministrator(page);
 const {replay}=testingSources(),{checkpoint}=replay;
 let reads=0;
 await page.route(url=>url.pathname==="/api/replays/test-checkpoint",route=>{
  expect(route.request().method()).toBe("GET");
  if(++reads===1)return route.fulfill({status:503,json:{error:"Checkpoint temporarily unavailable."}});
  return route.fulfill({json:{checkpoint}});
 });
 const url=await seedHandoff(page,replay);
 await page.goto(url);
 const workspace=page.getByRole("region",{name:"Gameplay testing workspace"});
 const session=workspace.locator("[data-test-session]");
 await expect(workspace.getByText("Checkpoint temporarily unavailable.")).toBeVisible({timeout:45000});
 expect(await page.evaluate(key=>sessionStorage.getItem(key),replay.entries[0][0])).not.toBeNull();
 await workspace.getByRole("button",{name:"Retry",exact:true}).click();
 await expect(session).toHaveAttribute("data-test-fingerprint",checkpoint.fingerprint,{timeout:45000});
 expect(await page.evaluate(key=>sessionStorage.getItem(key),replay.entries[0][0])).toBeNull();
 for(const owner of ["player","opponent"])for(const zone of ["discard-pile","hero"]){
   const image=workspace.locator(`[data-zone-id="${owner}-${zone}"] img[data-card-art-kind="flip"]`).first();
   await expect(image).toBeVisible();
   // The board uses physical portrait card orientation, while the
   // inspector uses -90deg readable orientation. The replay must preserve
   // the physical printing rather than applying the inspector transform.
   await expect(image).toHaveAttribute("data-card-art-presentation","physical");
   await expect(image).toHaveCSS("rotate","0deg");
   const bounds=await image.evaluate(img=>{
     const slot=img.parentElement!.getBoundingClientRect(),art=img.getBoundingClientRect();
     // Compare widths before the board's perspective projection. The taller
     // portrait slot and the shorter landscape scan project different corners.
     const style=getComputedStyle(img);
     const rotatedWidth=parseFloat(style.height)*parseFloat(style.scale);
     return {dx:art.left+art.width/2-slot.left-slot.width/2,dy:art.top+art.height/2-slot.top-slot.height/2,
       width:art.width,height:art.height,rotatedWidth,slotWidth:parseFloat(getComputedStyle(img.parentElement!).width)};
   });
   expect(Math.abs(bounds.dx)).toBeLessThan(1);
   expect(Math.abs(bounds.dy)).toBeLessThan(1);
   expect(bounds.height).toBeGreaterThan(bounds.width);
   expect(bounds.width).toBeGreaterThan(0);
 }
 await workspace.getByRole("button",{name:"Switch player perspective"}).click();
 await workspace.locator('[data-action="draw-card"]').click();
 await expect(session).toHaveAttribute("data-test-node","1");
 expect(await session.getAttribute("data-test-fingerprint")).not.toEqual(checkpoint.fingerprint);
 await page.reload();
 await expect(session).toHaveAttribute("data-test-node","1",{timeout:45000});
 expect(reads).toBe(3);
});

test("replay checkpoint API rejects an unauthenticated request",async({request})=>{
 const response=await request.get("/api/replays/test-checkpoint?id=test&before=1&after=2&command=DRAW_TURN_CARD");
 expect(response.status()).toBe(401);
});


test("advanced diagnostics inspect AI, verify assertions and exercise real presentation controls",async({page,context,baseURL})=>{
  test.setTimeout(100000);
  await context.addCookies([{name:"bbp_session",value:"control-center-local-fixture",url:baseURL!}]);await hydrateAdministrator(page);
  await page.goto("/admin/testing");
  const workspace=page.getByRole("region",{name:"Gameplay testing workspace"});
  const session=workspace.locator("[data-test-session]");
  await expect(session).toHaveAttribute("data-test-node","0",{timeout:45000});
  const diagnostics=workspace.getByRole("dialog",{name:"Rules diagnostics"});
  await workspace.getByRole("button",{name:"Rules diagnostics",exact:true}).click();
  await diagnostics.getByRole("button",{name:"AI",exact:true}).click();
  await diagnostics.getByRole("button",{name:"Inspect decision"}).click();
  await expect(diagnostics.getByText("Selected · draw turn card",{exact:true})).toBeVisible();
  await expect(session).toHaveAttribute("data-test-node","0");

  await diagnostics.getByText("AI vs AI simulation",{exact:true}).click();
  await diagnostics.getByRole("spinbutton",{name:"Runs",exact:true}).fill("1");
  await diagnostics.getByRole("spinbutton",{name:"Commands per run"}).fill("2");
  await diagnostics.getByRole("button",{name:"Run simulation"}).click();
  await expect(diagnostics.getByRole("status").filter({hasText:"Simulation complete"})).toBeVisible();
  await expect(session).toHaveAttribute("data-test-node","0");

  await diagnostics.getByRole("button",{name:"Assertions",exact:true}).click();
  await diagnostics.getByRole("combobox",{name:"Expected"}).selectOption("draw");
  await diagnostics.getByRole("button",{name:"Add assertion at step 0"}).click();
  await expect(diagnostics.getByText("Step 0 · Pass · Actual draw",{exact:true})).toBeVisible();
  await diagnostics.getByText("Regression export",{exact:true}).click();
  const download=page.waitForEvent("download");
  await diagnostics.getByRole("button",{name:"Download fixture",exact:true}).click();
  expect((await download).suggestedFilename()).toBe("gameplay-regression.json");

  await diagnostics.getByRole("button",{name:"Presentation",exact:true}).click();
  await diagnostics.getByRole("combobox",{name:"Battlefield width"}).selectOption("390");
  await diagnostics.getByRole("checkbox",{name:"Force reduced motion"}).check();
  await diagnostics.getByRole("button",{name:"Pause motion",exact:true}).click();
  await expect(diagnostics.getByRole("button",{name:"Resume motion",exact:true})).toBeVisible();
  await diagnostics.getByRole("button",{name:"Cancel presentation",exact:true}).click();
  await expect(diagnostics.getByText("Manual cancellation",{exact:true})).toBeVisible();
  await diagnostics.getByRole("button",{name:"Resume motion",exact:true}).click();
  await expect(session).toHaveAttribute("data-test-node","0");

  await page.reload();
  await expect(session).toHaveAttribute("data-test-node","0",{timeout:45000});
  await workspace.getByRole("button",{name:"Rules diagnostics",exact:true}).click();
  await diagnostics.getByRole("button",{name:"Assertions",exact:true}).click();
  await diagnostics.getByRole("button",{name:"Check all assertions"}).click();
  await expect(diagnostics.getByText("Step 0 · Pass · Actual draw",{exact:true})).toBeVisible();
});

test("interactive motion matches live timing and respects playback and accessibility boundaries",async({page})=>{
 await page.emulateMedia({reducedMotion:"no-preference"});
 await page.setContent(`
   <main data-presentation-mode="live"></main>
   <div data-persistent-gameplay-hud="true" data-interface-motion="full"></div>
   <div data-hand-card-surface></div><div data-card-preview-side></div>
   <div data-hud-region><button></button></div><div data-decision-panel></div>
   <div data-brawl-scoreboard></div><div data-damage-indicator></div>`);
 await page.addStyleTag({path:fileURLToPath(new URL("../../app/gameplay-presentation.css",import.meta.url))});
 const motion=()=>page.locator("[data-hand-card-surface],[data-card-preview-side],button,[data-decision-panel],[data-brawl-scoreboard],[data-damage-indicator]").evaluateAll(nodes=>nodes.map(node=>{
   const style=getComputedStyle(node);
   return [style.transitionDuration,style.transitionTimingFunction,style.animationName,style.animationDuration,style.animationTimingFunction];
 }));
 const live=await motion();
 expect(live[0][0]).toContain("0.15s");
 expect(live[0][1]).toContain("cubic-bezier(0.2, 0.8, 0.2, 1)");
 expect(live.slice(3).map(row=>row[3])).toEqual(["0.18s","0.24s","0.12s"]);
 await page.locator("main").evaluate(node=>node.dataset.presentationMode="replay");
 expect(await motion()).toEqual(live);
 const inactive=async()=>expect((await motion()).every(row=>row[0]==="0s"&&row[2]==="none")).toBe(true);
 await page.emulateMedia({reducedMotion:"reduce"});
 await inactive();
 await page.emulateMedia({reducedMotion:"no-preference"});
 const hud=page.locator("[data-persistent-gameplay-hud]");
 await hud.evaluate(node=>node.dataset.interfaceMotion="reduced");
 await inactive();
 await hud.evaluate(node=>node.dataset.interfaceMotion="full");
 for(const attribute of ["data-motion","data-viewport-changing"]){
   await page.locator("html").evaluate((node,key)=>node.setAttribute(key,key==="data-motion"?"reduced":"true"),attribute);
   await inactive();
   await page.locator("html").evaluate((node,key)=>node.removeAttribute(key),attribute);
 }
 expect(await motion()).toEqual(live);
 await hud.evaluate(node=>node.remove());
 await inactive();
});

test("testing windows preserve the gameplay viewport and restore hand previews",async({page,context,baseURL})=>{
 test.setTimeout(90000);
 await context.addCookies([{name:"bbp_session",value:"control-center-local-fixture",url:baseURL!}]);
 await hydrateAdministrator(page);
 await page.goto("/admin/testing");
 const workspace=page.getByRole("region",{name:"Gameplay testing workspace"});
 const hud=workspace.locator("[data-test-hud]");
 await expect(hud).toBeVisible({timeout:45000});
 const original=await hud.boundingBox();
 for(const name of ["Test timeline","Rules diagnostics","AI controllers"]){
   const toggle=workspace.getByRole("button",{name,exact:true});
   await toggle.click();
   const panel=workspace.getByRole("dialog",{name,exact:true});
   await expect(panel).toBeVisible();
   const edge=await panel.boundingBox();
   expect(edge!.x).toBeGreaterThanOrEqual(-1);
   expect(edge!.x+edge!.width).toBeLessThanOrEqual(page.viewportSize()!.width+1);
   const current=await hud.boundingBox();
   for(const key of ["x","y","width","height"] as const)expect(Math.abs(current![key]-original![key])).toBeLessThanOrEqual(1);
   await toggle.click();
   await expect(panel).toHaveCount(0);
   const hand=workspace.locator('[data-zone-kind="hand"][data-zone-owner="player"] [data-card-id]').last();
   await hand.hover();
   await expect(workspace.locator("[data-card-preview-visible=true]")).toBeVisible();
   await expect(workspace.locator('[data-action="draw-card"]')).toBeEnabled();
 }
});

test("portrait matrix extends alongside both three-row stacks",async({page,context,baseURL})=>{
 test.skip(page.viewportSize()!.width>760,"Portrait phone layout");
 test.setTimeout(80000);
 await context.addCookies([{name:"bbp_session",value:"control-center-local-fixture",url:baseURL!}]);
 await hydrateAdministrator(page);
 await page.goto("/admin/testing");
 const board=page.locator("[data-gameplay-surface]");
 await expect(board).toBeVisible({timeout:45000});
 await expect(board.locator("[data-hide-matrix-region] > svg").first()).toBeVisible();
 for(const size of [{width:390,height:844},{width:375,height:667},{width:430,height:932}]){
   await page.setViewportSize(size);
   await expect.poll(()=>board.evaluate(mat=>{
     const area=mat.getBoundingClientRect();
     const rect=(selector:string)=>mat.querySelector(selector)!.getBoundingClientRect();
     const matrix=rect("[data-hide-matrix-region]");
     const matrixElement=mat.querySelector<HTMLElement>("[data-hide-matrix-region]")!;
     const fittedWidth=parseFloat(matrixElement.style.getPropertyValue("--portrait-matrix-width"));
     const card=rect('[data-zone-kind="character-card"]');
     const upper=rect('[data-zone-group="play-area-cards"][data-zone-owner="opponent"]');
     const lower=rect('[data-zone-group="play-area-cards"][data-zone-owner="player"]');
     const base=Math.min(area.width*.12,area.height*.073);
     const stackRoom=area.width*.48-card.width*2.06-5;
     const characterRoom=area.height*.33-card.width*2.24-5;
     const expected=Math.min(area.width*.145,area.height*.085,
       (area.width*.48-5-.8*(area.width*.48-base*2.08-5))/2.06,
       (area.height*.33-5-.8*(area.height*.33-base*2.28-5))/2.24);
     return Number.isFinite(fittedWidth) && fittedWidth>0 && Math.abs(matrix.width-fittedWidth)<1.5 &&
       Math.abs(card.width-expected)<1 && card.width>=base*1.10 &&
       stackRoom>=.8*(area.width*.48-base*2.08-5)-1 &&
       characterRoom>=.8*(area.height*.33-base*2.28-5)-1 &&
       matrix.height>area.height*.6 &&
       upper.height>card.height*3 && lower.height>card.height*3 &&
       matrix.top<upper.bottom-card.height && matrix.bottom>lower.top+card.height;
   })).toBe(true);
 }
});

test("interactive Cubbo Bot controls only the assigned seat and can be paused, stepped and disengaged",async({page,context,baseURL})=>{
 test.setTimeout(100000);
 await context.addCookies([{name:"bbp_session",value:"control-center-local-fixture",url:baseURL!}]);
 await hydrateAdministrator(page);
 const forbidden:string[]=[];
 page.on("request",request=>{if(request.method()!=="GET"&&/\/api\/(?:game|match|lobby|replays?|ranked)(?:\/|\?|$)/.test(request.url()))forbidden.push(request.url());});
 await page.goto("/admin/testing");
 const workspace=page.getByRole("region",{name:"Gameplay testing workspace"});
 const session=workspace.locator("[data-test-session]");
 await expect(session).toHaveAttribute("data-test-node","0",{timeout:45000});
 const menu=workspace.getByRole("button",{name:"AI controllers",exact:true});
 await menu.click();
 const a=workspace.getByLabel("Player 1 controller"),b=workspace.getByLabel("Player 2 controller");
 await expect(a).toHaveValue("manual");
 await b.selectOption("ai");
 await expect(session).toHaveAttribute("data-test-node","1",{timeout:45000});
 await expect(workspace.getByText("Waiting for a manual action or supported transition.",{exact:true})).toBeVisible({timeout:45000});
 await workspace.getByRole("button",{name:"Pause AI",exact:true}).click();
 await a.selectOption("ai");
 const step=workspace.getByRole("button",{name:"Step AI",exact:true});
 await expect(step).toBeEnabled({timeout:45000});
 await step.click();
 await expect(session).toHaveAttribute("data-test-node","2",{timeout:45000});
 await expect(workspace.getByRole("button",{name:"Resume AI",exact:true})).toBeEnabled({timeout:45000});
 await expect(session).toHaveAttribute("data-test-phase","energize");
 await b.selectOption("manual");
 await a.selectOption("manual");
 await expect(session).toHaveAttribute("data-test-node","2");
 await page.reload();
 await expect(session).toHaveAttribute("data-test-node","2",{timeout:45000});
 await menu.click();
 await expect(a).toHaveValue("manual");
 await expect(b).toHaveValue("manual");
 expect(forbidden).toEqual([]);
});


test("testing battlefield context menu adds cards through the Compendium gallery",async({page,context,baseURL},testInfo)=>{
 test.skip(Boolean(testInfo.project.use.hasTouch),"Right-click testing interactions require a mouse.");
 test.setTimeout(110000);
 await context.addCookies([{name:"bbp_session",value:"control-center-local-fixture",url:baseURL!}]);
 await hydrateAdministrator(page);
 await page.goto("/admin/testing");
 const workspace=page.getByRole("region",{name:"Gameplay testing workspace"});
 await expect(workspace.getByLabel("Game play area",{exact:true})).toBeVisible({timeout:45000});
 const hand=workspace.locator('[data-zone-kind="hand"][data-zone-owner="player"]').first();
 await expect(hand).toBeVisible();
 await hand.click({button:"right"});
 const menu=workspace.getByRole("menu",{name:"Testing context actions"});
 await expect(menu.getByRole("button",{name:"Add cards",exact:true})).toBeVisible();
 await menu.getByRole("button",{name:"Add cards",exact:true}).click();
 const gallery=workspace.getByRole("dialog",{name:"Add cards",exact:true});
 await expect(gallery).toBeVisible();
 await expect(gallery.locator("[data-cards-gallery]")).toHaveAttribute("data-cards-view","detailed");
 await expect(gallery.getByRole("searchbox",{name:"Search card catalogue"})).toBeVisible();
 await gallery.locator('[data-cards-gallery] button[aria-pressed]').first().click();
 await expect(gallery.getByRole("button",{name:"Add selected cards"})).toBeEnabled();
 await gallery.getByRole("button",{name:"Add selected cards"}).click();
 await expect(workspace.locator("[data-test-node]")).toHaveAttribute("data-test-node","1",{timeout:45000});
 await expect(gallery).toHaveCount(0);
 await expect(workspace.getByRole("dialog",{name:"Edit Current State"})).toHaveCount(0);
});

test("Fixation resolution target survives HUD updates, perspective changes and timeline seeking",async({page,context,baseURL})=>{
 test.setTimeout(120000);
 await context.addCookies([{name:"bbp_session",value:"control-center-local-fixture",url:baseURL!}]);await hydrateAdministrator(page);
 const faults:string[]=[];page.on("pageerror",error=>faults.push(error.message));
 const url=await seedHandoff(page,testingSources().fixation);
 await page.goto(url);
 const workspace=page.getByRole("region",{name:"Gameplay testing workspace"});
 const session=workspace.locator("[data-test-session]");
 await expect(session).toHaveAttribute("data-test-phase","power",{timeout:45000});
 // The preset's active Bakugan opened this turn. Open an inactive Character
 // on the previous turn so exactly one legal target exists.
 await workspace.getByRole("button",{name:"Edit current state",exact:true}).click();
 await workspace.getByRole("dialog",{name:"Edit Current State"}).getByRole("button",{name:"Advanced state inspector"}).click();
 const editor=workspace.getByRole("dialog",{name:"Advanced state inspector"});
 await editor.getByRole("combobox",{name:"Scope",exact:true}).selectOption("bakugan");
 await editor.getByRole("combobox",{name:"Player",exact:true}).selectOption("A");
 await editor.getByRole("combobox",{name:"Bakugan",exact:true}).selectOption("1");
 await editor.getByRole("combobox",{name:"Field",exact:true}).selectOption("open");
 await editor.getByRole("textbox",{name:"JSON value"}).fill("true");
 await editor.getByRole("button",{name:"Stage JSON edit"}).click();
 await editor.getByRole("combobox",{name:"Field",exact:true}).selectOption("openedTurn");
 await editor.getByRole("textbox",{name:"JSON value"}).fill("1");
 await editor.getByRole("button",{name:"Stage JSON edit"}).click();
 await editor.getByRole("button",{name:"Apply 2 edits"}).click();
 await expect(session).toHaveAttribute("data-test-node","1",{timeout:45000});
 await workspace.locator('[data-zone-kind="hand"][data-zone-owner="player"]').getByRole("button",{name:/Fixation/}).click();
 await workspace.locator('[data-action="play-card"]').click();
 await expect(session).toHaveAttribute("data-test-node","2");
 await workspace.locator('[data-action="pass-turn"]').click();
 await expect(session).toHaveAttribute("data-test-node","3");
 await workspace.getByRole("button",{name:"Switch player perspective"}).click();
 await workspace.locator('[data-action="pass-turn"]').click();
 await expect(session).toHaveAttribute("data-test-node","4");
 await workspace.getByRole("button",{name:"Switch player perspective"}).click();
 const confirm=workspace.locator('[data-action="confirm-choice"]');
 await expect(confirm).toBeVisible();
 await expect(confirm).toBeDisabled();
 const target=workspace.locator('[data-target-valid="true"][data-target-candidate="true"]').first();
 await target.click();
 await expect(confirm).toBeEnabled();
 await confirm.click();
 await expect(session).toHaveAttribute("data-test-node","5");
 await workspace.getByRole("button",{name:"Previous test step"}).click();
 await expect(session).toHaveAttribute("data-test-node","4");
 await expect(confirm).toBeVisible();
 await expect(confirm).toBeDisabled();
 await expect(target).toBeVisible();
 await expect(workspace.getByText("Gameplay presentation paused")).toHaveCount(0);
 expect(faults).toEqual([]);
});

test("Aquocrawler exposes both Batch priority passes and permits declining the Energize trigger",async({page,context,baseURL})=>{
 test.setTimeout(100000);
 await context.addCookies([{name:"bbp_session",value:"control-center-local-fixture",url:baseURL!}]);await hydrateAdministrator(page);
 const faults:string[]=[];page.on("pageerror",error=>faults.push(error.message));
 const source=testingSources().aquocrawler;
 await page.route(url=>url.pathname==="/api/replays/test-checkpoint",route=>route.fulfill({json:{checkpoint:source.checkpoint}}));
 await page.goto(await seedHandoff(page,source));
 const workspace=page.getByRole("region",{name:"Gameplay testing workspace"});
 const session=workspace.locator("[data-test-session]");
 await expect(session).toHaveAttribute("data-test-phase","energize",{timeout:45000});
 const pass=workspace.locator('[data-action="pass-turn"]');
 await expect(pass).toBeVisible();
 await pass.click();
 await expect(session).toHaveAttribute("data-test-node","1");
 await workspace.getByRole("button",{name:"Switch player perspective"}).click();
 await expect(pass).toBeVisible();
 await pass.click();
 await expect(session).toHaveAttribute("data-test-node","2");
 await workspace.getByRole("button",{name:"Switch player perspective"}).click();
 // The shared optional choice presenter must permit Skip even if payment is disabled.
 await expect(workspace.getByText("Pay 2 Energy?",{exact:false}).first()).toBeVisible();
 const skip=workspace.getByRole("button",{name:"Skip",exact:true}).first();
 await expect(skip).toBeEnabled();
 await skip.click();
 await expect(session).toHaveAttribute("data-test-phase","selection");
 expect(faults).toEqual([]);
});

test("regular testing catalogue lists and inserts an unpublished Pending Review printing",async({page,context,baseURL})=>{
 test.setTimeout(110000);
 await context.addCookies([{name:"bbp_session",value:"control-center-local-fixture",url:baseURL!}]);
 await hydrateAdministrator(page);
 const bundle=testingSources().second;
 const id="sg-1-testing-preview",card={...bundle.card,id,number:1,collectorNumber:"1",slug:"testing-pending-preview",displayName:"Testing Pending Preview",constructionIdentity:"identity:"+id};
 const definition={...bundle.authoredDefinition!,cardId:id,printingId:id,cardName:card.displayName};
 await page.route(url=>url.pathname==="/api/admin"&&url.searchParams.get("section")==="testing-catalogue",route=>route.fulfill({json:{imports:[{card,definition,status:"pending-review",issues:[],approvedRevision:0}],staged:[]}}));
 await page.goto("/admin/testing");
 const workspace=page.getByRole("region",{name:"Gameplay testing workspace"});
 await expect(workspace.getByLabel("Game play area",{exact:true})).toBeVisible({timeout:45000});
 await workspace.getByRole("button",{name:"Edit current state"}).click();
 await workspace.getByRole("dialog",{name:"Edit Current State"}).getByRole("button",{name:"Cards",exact:true}).click();
 await workspace.getByRole("dialog",{name:"Edit Cards",exact:true}).getByRole("button",{name:"Add cards",exact:true}).click();
 const gallery=workspace.getByRole("dialog",{name:"Add cards",exact:true});
 await gallery.getByRole("combobox",{name:"Card version"}).selectOption("pending-review");
 await expect(gallery.getByText("1 matching cards",{exact:false})).toBeVisible();
 await expect(gallery.getByText("Pending Review",{exact:true}).last()).toBeVisible();
 await gallery.locator('[data-cards-gallery] button[aria-pressed]').first().click();
 await gallery.getByRole("button",{name:"Add selected cards"}).click();
 await expect(workspace.locator("[data-test-node]")).toHaveAttribute("data-test-node","1",{timeout:45000});
 await expect(gallery).toHaveCount(0);
 // A real worker commitment and persistent snapshot, not only a catalogue tile.
 await expect.poll(()=>page.evaluate(()=>{const s=sessionStorage.getItem("bbp-testing-session-v1:cc-0");return s?JSON.parse(s).recipe.catalogueDrafts?.[0]?.card?.id:null;})).toBe(id);
});

test("catalogue review warnings stay in Session management without covering gameplay",async({page,context,baseURL})=>{
 test.setTimeout(110000);
 await context.addCookies([{name:"bbp_session",value:"control-center-local-fixture",url:baseURL!}]);
 await hydrateAdministrator(page);
 const bundle=testingSources().second;
 const key="bbp-card-editor-draft-v2:cc-0:"+encodeURIComponent(bundle.card.id);
 const record={version:bundle.editorVersion,baseFingerprint:"stale",draft:bundle.card,rules:bundle.authoredRules,updatedAt:1};
 await page.addInitScript(({key,record})=>localStorage.setItem(key,JSON.stringify(record)),{key,record});
 await page.route(url=>url.pathname==="/api/admin"&&url.searchParams.get("section")==="testing-catalogue",route=>route.fulfill({json:{imports:[],staged:[]}}));
 await page.route(url=>url.pathname==="/api/admin"&&url.searchParams.get("section")==="card-editor",route=>route.fulfill({json:{card:{catalogId:bundle.card.id},reviewed:bundle.authoredDefinition,publishedRevision:1}}));
 await page.goto("/admin/testing");
 const workspace=page.getByRole("region",{name:"Gameplay testing workspace"});
 const board=workspace.getByLabel("Game play area",{exact:true});
 const menu=workspace.getByRole("button",{name:"Session management",exact:true});
 const warning=bundle.card.id.toUpperCase()+": Draft requires review after a catalogue change.";
 await expect(board).toBeVisible({timeout:45000});
 await expect(menu).toHaveAttribute("data-catalogue-warning","true");
 await expect(workspace.getByText(warning,{exact:true})).toHaveCount(0);
 const before=await board.boundingBox();
 await menu.click();
 const dialog=workspace.getByRole("dialog",{name:"Session management",exact:true});
 await expect(dialog.getByText(warning,{exact:true})).toBeVisible();
 await dialog.getByRole("button",{name:"Close session management"}).click();
 await expect(dialog).toHaveCount(0);
 await expect(workspace.getByText(warning,{exact:true})).toHaveCount(0);
 expect(await board.boundingBox()).toEqual(before);
 await page.evaluate(key=>localStorage.removeItem(key),key);
 await menu.click();
 await dialog.getByRole("button",{name:"Refresh testing catalogue"}).click();
 await page.getByRole("button",{name:"Restart test",exact:true}).click();
 await expect(menu).not.toHaveAttribute("data-catalogue-warning","true",{timeout:45000});
 await expect(board).toBeVisible({timeout:45000});
});
