import {expect,test,type Page} from "@playwright/test";
import {execFileSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import type {ReplayTransportBundle} from "../../lib/engine/replay-types";
import type {MatchResultRecord} from "../../lib/persistence";

type ReplayFixture={id:string;bundle:ReplayTransportBundle;drawFrame:number;energyFrame:number;handAfterDraw:number;handAfterEnergy:number};
let cachedReplay:ReplayFixture|undefined;
function replayFixture(){
  // Playwright's native ESM loader must not load the catalogue JSON or engine.
  // Generate the real command recording using the project's existing TSX loader.
  return cachedReplay??=JSON.parse(execFileSync(process.execPath,["--import","tsx",fileURLToPath(new URL("../fixtures/gameplay-replay.mts",import.meta.url))],{encoding:"utf8",maxBuffer:16*1024*1024})) as ReplayFixture;
}
async function mock(page:Page){
  const replay=replayFixture();
  const user={id:"records-owner",email:"fixture@example.invalid",displayName:"Different Viewer",faction:"Pyrus",createdAt:1700000000000,roles:[]};
  const records:MatchResultRecord[]=Array.from({length:12},(_,i)=>({
    id:"record-"+i,result:i%2?"Defeat":"Victor",opponent:"Opponent "+i,score:i%2?"0–1":"1–0",reason:"Match complete",
    at:new Date(Date.UTC(2026,10,1+i,10)).toISOString(),mode:i<2?"ranked":i===11?"online":"training",format:"bo1",replayAvailable:true,replayStorage:"server"
  }));
  records[11]={...records[11],id:replay.id,replayId:replay.id,opponent:"Recorded Alpha",result:"Defeat",score:"0–1",startedAt:"2026-11-12T09:30:00Z"};
  const data={schemaVersion:1,profile:{name:user.displayName,faction:user.faction,avatar:"",titleId:"battle-planet-brawler",signedIn:true},decks:[]};
  await page.route(url=>url.pathname==="/api/auth",route=>route.fulfill({json:{user}}));
  await page.route(url=>url.pathname==="/api/user-data",route=>route.fulfill({json:{data,updatedAt:1700000000000,revisions:{},resetVersion:0}}));
  await page.route(url=>url.pathname==="/api/user-data/history",route=>route.fulfill({json:{history:records,resetVersion:0}}));
  await page.route(url=>url.pathname==="/api/lobby/session",route=>route.fulfill({json:{status:"none",accountId:user.id}}));
  await page.route(url=>url.pathname==="/api/social",route=>route.fulfill({json:{snapshot:{selfPresence:{kind:"lobby",mode:"ranked",away:false},friends:[],incomingRequests:[],outgoingRequests:[],onlineBrawlers:[],offlineBrawlers:[],invitations:[],activeLobby:null,unreadCount:0}}}));
  await page.route(url=>url.pathname==="/api/social/messages",route=>route.fulfill({json:{inbox:{conversations:[],blockedIds:[],unreadCount:0}}}));
  await page.routeWebSocket("**/api/social/socket",ws=>ws.send(JSON.stringify({type:"presence.snapshot"})));
  await page.route(url=>url.pathname==="/api/profile-rewards",route=>route.fulfill({json:{achievements:[],assignments:{titles:{},covers:{},avatars:{}}}}));
  await page.route(url=>url.pathname==="/api/replays",route=>{
    const url=new URL(route.request().url());
    return route.fulfill({json:url.searchParams.has("id")?{bundle:replay.bundle}:{records:[records[11]]}});
  });
  return replay;
}
test("only the latest ten records are visible; mode tabs do not expand retention",async({page})=>{
  await mock(page);
  await page.goto("/profile/records");
  const list=page.getByRole("list",{name:"Match records",exact:true});
  await expect(list.getByRole("listitem")).toHaveCount(10,{timeout:15000});
  await expect(list.getByRole("listitem").first()).toContainText("Recorded Alpha");
  await expect(page.getByRole("searchbox")).toHaveCount(0);
  const tabs=page.getByRole("navigation",{name:"Match modes"});
  await tabs.getByRole("link",{name:"Ranked"}).click();
  await expect(page.getByText("No records in this mode")).toBeVisible();
  await tabs.getByRole("link",{name:"Casual"}).click();
  await expect(list.getByRole("listitem")).toHaveCount(1);
  await list.getByRole("link",{name:/View match record: Recorded Alpha/}).click();
  const details=page.getByRole("dialog",{name:"Match Record"});
  await expect(details).toBeVisible();
  await expect(details.getByText("30m 0s")).toBeVisible();
  await expect(details.getByRole("button",{name:"Watch Replay"})).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(details).toHaveCount(0);
  await expect(page).toHaveURL(/\/profile\/records\?mode=casual$/);
});
test("replay viewer has both recorded names and the same controls on every viewport",async({page})=>{
  const replay=await mock(page);
  await page.goto("/profile/records/"+encodeURIComponent(replay.id)+"/replay?mode=casual");
  const viewer=page.getByRole("region",{name:"Replay viewer"});
  const header=viewer.locator("header").filter({has:page.getByRole("button",{name:"Return to Match Records"})});
  await expect(header.getByText("Recorded Alpha",{exact:true})).toBeVisible({timeout:30000});
  await expect(header.getByText("Recorded Beta",{exact:true})).toBeVisible();
  await expect(viewer.getByText("Different Viewer",{exact:true})).toHaveCount(0);
  const labels=["First replay frame","Previous replay frame","Play replay","Next replay frame","Last replay frame"];
  for(const label of labels)await expect(viewer.getByRole("button",{name:label,exact:true})).toBeVisible();
  await expect(viewer.getByRole("slider",{name:"Replay position"})).toBeVisible();
  await expect(viewer.getByRole("combobox",{name:"Playback speed"})).toBeVisible();
  await expect(viewer.getByRole("complementary",{name:"Event log"})).toHaveCount(0);
  await viewer.getByRole("button",{name:"Event log",exact:true}).click();
  const log=viewer.getByRole("complementary",{name:"Event log"});
  await expect(log).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(log).toHaveCount(0);
  await viewer.getByRole("button",{name:"Return to Match Records"}).click();
  await expect(page).toHaveURL(/\/profile\/records\?mode=casual$/);
});
test("direct record links open playback",async({page})=>{
  const replay=await mock(page);
  await page.goto("/profile/records/"+encodeURIComponent(replay.id)+"/replay");
  await expect(page).toHaveURL(/\/profile\/records\/[^/]+\/replay$/);
  await expect(page.getByRole("region",{name:"Replay viewer"})).toBeVisible({timeout:15000});
});

test("replay transport settles on seeks and preserves paused state through viewport changes",async({page},testInfo)=>{
  const errors:string[]=[];
  page.on("pageerror",error=>errors.push(error.message));
  const replay=await mock(page);
  await page.goto("/profile/records/"+encodeURIComponent(replay.id)+"/replay?mode=casual");
  const viewer=page.getByRole("region",{name:"Replay viewer"});
  const slider=viewer.getByRole("slider",{name:"Replay position"});
  await expect(slider).toBeEnabled({timeout:30000});
  const last=await slider.getAttribute("max");
  expect(Number(last)).toBeGreaterThan(0);
  if(await slider.inputValue()!=="0")await viewer.getByRole("button",{name:"First replay frame"}).click();
  await expect(slider).toHaveValue("0");
  const board=viewer.locator('[data-gameplay-surface="true"]');
  await expect(board).toBeVisible();
  const hand=viewer.locator('[data-zone-kind="hand"][data-zone-owner="player"] [data-hand-card-surface="true"]');
  await slider.fill(String(replay.drawFrame));
  await expect(hand).toHaveCount(replay.handAfterDraw);
  await slider.fill(String(replay.energyFrame));
  await expect(hand).toHaveCount(replay.handAfterEnergy);
  await expect(viewer.locator('[data-zone-kind="energy"][data-zone-owner="player"] [data-card-id]').first()).toBeVisible();
  await viewer.getByRole("button",{name:"Last replay frame"}).click();
  await expect(slider).toHaveValue(last!);
  await expect(viewer.locator("[data-animation-owned=true]")).toHaveCount(0);
  await viewer.getByRole("combobox",{name:"Playback speed"}).selectOption("0.5");
  await viewer.getByRole("button",{name:"First replay frame"}).click();
  await expect(slider).toHaveValue("0");
  const size=page.viewportSize()!;
  await page.setViewportSize({width:size.height,height:size.width});
  await expect(viewer.getByRole("button",{name:"Play replay"})).toBeVisible();
  await expect(slider).toHaveValue("0");
  await expect(viewer.getByRole("button",{name:"Last replay frame"})).toBeVisible();
  await page.setViewportSize(size);
  await viewer.getByRole("button",{name:"Play replay"}).click();
  await expect.poll(async()=>Number(await slider.inputValue()),{timeout:10000}).toBeGreaterThan(0);
  await viewer.getByRole("button",{name:"Pause replay"}).click();
  const stopped=await slider.inputValue();
  await expect(viewer.getByRole("button",{name:"Play replay"})).toBeVisible();
  await viewer.getByRole("combobox",{name:"Playback speed"}).selectOption("4");
  await expect(slider).toHaveValue(stopped);
  await viewer.getByRole("button",{name:"First replay frame"}).click();
  await expect(slider).toHaveValue("0");
  expect(Number(stopped)).toBeGreaterThan(0);
  await expect(viewer.locator("[data-animation-owned=true]")).toHaveCount(0);
  await testInfo.attach("replay-"+testInfo.project.name,{body:await page.screenshot(),contentType:"image/png"});
  expect(errors).toEqual([]);
});

test("historical Training records show Cubbo BOT without renaming human opponents",async({page})=>{
  await mock(page);
  await page.goto("/profile/records?mode=training");
  const list=page.getByRole("list",{name:"Match records",exact:true});
  await expect(list.getByRole("listitem")).toHaveCount(9,{timeout:15000});
  const entries=list.getByRole("link",{name:/View match record: Cubbo BOT/});
  await expect(entries).toHaveCount(9);
  await entries.first().click();
  await expect(page.getByRole("dialog",{name:"Match Record"}).getByText("vs Cubbo BOT")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("navigation",{name:"Match modes"}).getByRole("link",{name:"Casual"}).click();
  await expect(list.getByRole("listitem")).toHaveCount(1);
  await expect(list.getByRole("listitem").first()).toContainText("Recorded Alpha");
});
