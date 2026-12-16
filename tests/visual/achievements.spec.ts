import {expect,test,type Page} from "@playwright/test";
const definitions=[
  {id:"first-deck",name:"Battle Ready",description:"Build your first legal Standard deck.",category:"Arsenal",metric:"standardDecks",target:1},
  {id:"deck-builder",name:"Arsenal Architect",description:"Build three distinct legal Standard decks.",category:"Arsenal",metric:"standardDecks",target:3},
  {id:"first-brawl",name:"Enter the Brawl",description:"Finish your first game.",category:"Arena",metric:"matches",target:1,trainingAllowed:true},
  {id:"first-win",name:"Winning Start",description:"Win three games.",category:"Arena",metric:"wins",target:3,trainingAllowed:true},
  {id:"online-five",name:"Ranked Debut",description:"Win your first Ranked game.",category:"Arena",metric:"rankedWins",target:1},
  {id:"publisher",name:"Share the Strategy",description:"Publish one distinct legal Standard deck.",category:"Brawler Network",metric:"publishedDecks",target:1},
];
async function mock(page:Page,roles:string[]=[]){
  const user={id:"achievement-fixture",email:"fixture@example.invalid",displayName:"AchievementTester",faction:"Pyrus",createdAt:1700000000000,roles};
  const completed=["first-deck","first-brawl","first-win","publisher"];
  const data={schemaVersion:1,profile:{name:user.displayName,faction:user.faction,avatar:"",titleId:"battle-planet-brawler",signedIn:true,achievementCompletions:Object.fromEntries(completed.map(id=>["achievement:v1:"+id,"2026-07-01T00:00:00.000Z"])),showcaseAchievementIds:completed.slice(0,3)},decks:[]};
  await page.route(url=>url.pathname==="/api/auth",route=>route.fulfill({json:{user}}));
  await page.route(url=>url.pathname==="/api/user-data",route=>route.fulfill({json:{data,updatedAt:1700000000000,revisions:{},resetVersion:0}}));
  await page.route(url=>url.pathname==="/api/user-data/history",route=>route.fulfill({json:{history:[],resetVersion:0}}));
  await page.route(url=>url.pathname==="/api/lobby/session",route=>route.fulfill({json:{status:"none",accountId:user.id}}));
  await page.route(url=>url.pathname==="/api/social",route=>route.fulfill({json:{snapshot:{selfPresence:{kind:"lobby",mode:"ranked",away:false},friends:[],incomingRequests:[],outgoingRequests:[],onlineBrawlers:[],offlineBrawlers:[],invitations:[],activeLobby:null,unreadCount:0}}}));
  await page.route(url=>url.pathname==="/api/social/messages",route=>route.fulfill({json:{inbox:{conversations:[],blockedIds:[],unreadCount:0}}}));
  await page.routeWebSocket("**/api/social/socket",ws=>ws.send(JSON.stringify({type:"presence.snapshot"})));
  await page.route(url=>url.pathname==="/api/profile-rewards",route=>route.fulfill({json:{achievements:definitions,assignments:{titles:{"battle-ready":"first-deck"},covers:{"aquos-hyper-trox-ultra":"publisher"},avatars:{}}}}));
}
test("category tabs, filtered totals and single-row anchored toolbar",async({page})=>{
  await mock(page);
  await page.goto("/profile/achievements");
  const categories=page.getByRole("navigation",{name:"Achievement categories"});
  await expect(page.getByRole("button",{name:"View achievement: Battle Ready"})).toBeVisible({timeout:15000});
  await expect(page.getByRole("button",{name:"Manage Achievements",exact:true})).toHaveCount(0);
  await expect(categories.getByRole("button")).toHaveCount(5);
  await expect(categories.getByRole("button",{name:"Arsenal",exact:true})).toBeVisible();
  await expect(page.getByRole("status",{name:"4 of 6 matching achievements completed"})).toHaveText("4 / 6");
  await categories.getByRole("button",{name:"Arsenal",exact:true}).click();
  await expect(page.getByRole("status",{name:"1 of 2 matching achievements completed"})).toHaveText("1 / 2");
  const search=page.getByRole("searchbox",{name:"Search achievements"}),status=page.getByRole("button",{name:"Completion filter: All statuses"}),sort=page.getByRole("button",{name:/Sort achievements:/});
  const positions=await Promise.all([search.boundingBox(),status.boundingBox(),sort.boundingBox()]);
  expect(Math.abs((positions[0]!.y+positions[0]!.height/2)-(positions[1]!.y+positions[1]!.height/2))).toBeLessThan(3);
  expect(positions[1]!.y).toBeCloseTo(positions[2]!.y,0);
  await status.click();
  const menu=page.getByRole("menu",{name:"Completion status"});
  await expect(menu.getByRole("menuitemradio",{name:"All statuses"})).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("status",{name:"1 of 1 matching achievements completed"})).toHaveText("1 / 1");
  await expect(page.getByRole("menu")).toHaveCount(0);
  await expect(page.getByRole("button",{name:"Completion filter: Completed"})).toBeFocused();
  await search.fill("not found");
  await expect(page.getByRole("status",{name:"0 of 0 matching achievements completed"})).toHaveText("0 / 0");
  await expect(page.getByText("No matching achievements")).toBeVisible();
  await page.getByRole("button",{name:"Clear Filters"}).click();
  await expect(page.getByRole("button",{name:"View achievement: Battle Ready"})).toBeVisible();
  await sort.click();
  await page.getByRole("menuitemradio",{name:"Completion — lowest first"}).click();
  await expect(page.getByRole("list",{name:"Achievements",exact:true}).getByRole("button").first()).toHaveAttribute("aria-label","View achievement: Arsenal Architect");
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
});
test("details show current reward, allow atomic showcase replacement and restore focus",async({page})=>{
  await mock(page);
  await page.goto("/profile/achievements?category=Brawler+Network&status=completed");
  const entry=page.getByRole("button",{name:"View achievement: Share the Strategy"});
  await expect(entry).toBeVisible({timeout:15000});
  await expect(page).toHaveURL(/\/profile\/achievements\?category=Brawler\+Network&status=completed/);
  await entry.click();
  const dialog=page.getByRole("dialog",{name:"Achievement",exact:true});
  await expect(dialog.getByText("Aquos Hyper Trox Ultra")).toBeVisible();
  await expect(dialog.getByText("Unlocked reward")).toBeVisible();
  const bounds=await dialog.boundingBox();
  if(page.viewportSize()!.width<=850){expect(bounds!.width).toBeCloseTo(page.viewportSize()!.width,0);expect(bounds!.height).toBeCloseTo(page.viewportSize()!.height,0);}
  await dialog.getByRole("button",{name:"Showcase on Profile"}).click();
  const replace=page.getByRole("dialog",{name:"Replace Showcase"});
  await expect(replace).toBeVisible();
  await replace.getByRole("button",{name:/Battle Ready/}).click();
  await expect(dialog.getByRole("button",{name:"Remove from Showcase"})).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(entry).toBeFocused();
});
test("guest achievement deep link preserves filters through the inline sign-in gate",async({page})=>{
  await page.route(url=>url.pathname==="/api/auth",route=>route.fulfill({json:{user:null}}));
  await page.goto("/profile/achievements?category=Arena&status=in-progress");
  await expect(page).toHaveURL(/\/profile\/achievements\?category=Arena&status=in-progress$/);
  await page.locator('[data-account-required="achievements"]').getByRole("button",{name:"Log In"}).click();
  await expect(page.getByRole("dialog",{name:"Log In"})).toBeVisible();
  const intent=await page.evaluate(()=>JSON.parse(sessionStorage.getItem("bbp-account-intent-v1")??"null"));
  expect(intent?.returnTo).toBe("/profile/achievements?category=Arena&status=in-progress");
});

test("Profile showcase uses the same achievement catalogue with local filters and nested details",async({page})=>{
  await mock(page);
  await page.goto("/profile");
  const trigger=page.getByRole("button",{name:"Achievements",exact:true});
  await trigger.click();
  const picker=page.getByRole("dialog",{name:"Achievements",exact:true});
  await expect(picker.locator('[data-achievement-catalogue="showcase"]')).toBeVisible();
  await expect(picker.getByRole("navigation",{name:"Achievement categories"}).getByRole("button")).toHaveCount(5);
  await picker.getByRole("searchbox",{name:"Search achievements"}).fill("Share the Strategy");
  await expect(page).toHaveURL(/\/profile$/);
  const entry=picker.getByRole("button",{name:"View achievement: Share the Strategy"});
  await entry.click();
  const detail=page.getByRole("dialog",{name:"Achievement",exact:true});
  await expect(detail.getByText("Aquos Hyper Trox Ultra")).toBeVisible();
  await detail.getByRole("button",{name:"Showcase on Profile"}).click();
  const replacement=page.getByRole("dialog",{name:"Replace Showcase"});
  await replacement.getByRole("button",{name:/Battle Ready/}).click();
  await expect(detail.getByRole("button",{name:"Remove from Showcase"})).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(detail).toHaveCount(0);
  await expect(picker).toBeVisible();
  await expect(entry).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(picker).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await expect(page.getByRole("region",{name:"Showcased Achievements"}).getByText("Share the Strategy")).toBeVisible();
  await expect(page).toHaveURL(/\/profile$/);
});

test("administrator management action is anchored independently of filtered totals",async({page})=>{
  await mock(page,["administrator"]);
  await page.route(url=>url.pathname==="/api/admin/achievement-rewards",route=>route.fulfill({json:{achievements:definitions,assignments:{titles:{},covers:{},avatars:{}}}}));
  await page.goto("/profile/achievements");
  const manage=page.getByRole("button",{name:"Manage Achievements",exact:true});
  const title=page.getByRole("heading",{name:"Achievements",exact:true});
  const progress=page.getByRole("progressbar",{name:"Filtered achievement completion"});
  const categories=page.getByRole("navigation",{name:"Achievement categories"});
  const search=page.getByRole("searchbox",{name:"Search achievements"});
  await expect(page.getByRole("status",{name:"4 of 6 matching achievements completed"})).toBeVisible({timeout:15000});
  await expect(manage).toBeVisible();
  const measure=async()=>{
    const [button,heading,bar,counter]=await Promise.all([manage.boundingBox(),title.boundingBox(),progress.boundingBox(),page.getByRole("status",{name:/matching achievements completed/}).boundingBox()]);
    expect(button).not.toBeNull();expect(heading).not.toBeNull();expect(bar).not.toBeNull();expect(counter).not.toBeNull();
    expect(Math.abs(button!.y+button!.height/2-heading!.y-heading!.height/2)).toBeLessThan(2);
    expect(bar!.y).toBeGreaterThan(button!.y+button!.height);
    expect(Math.abs(bar!.y+bar!.height/2-counter!.y-counter!.height/2)).toBeLessThan(2);
    expect(Math.abs(button!.x+button!.width-counter!.x-counter!.width)).toBeLessThan(2);
    return {right:button!.x+button!.width,left:button!.x,top:button!.y,width:button!.width,height:button!.height};
  };
  const initial=await measure();
  if(page.viewportSize()!.width<=850){
    expect(initial.width).toBeCloseTo(44,0);
    expect(initial.height).toBeGreaterThanOrEqual(44);
    await expect(manage.locator("span")).toBeHidden();
  }else{
    await expect(manage.locator("span")).toBeVisible();
  }
  await categories.getByRole("button",{name:"Arsenal",exact:true}).click();
  await expect(page.getByRole("status",{name:"1 of 2 matching achievements completed"})).toBeVisible();
  expect(await measure()).toEqual(initial);
  await search.fill("not found");
  await expect(page.getByRole("status",{name:"0 of 0 matching achievements completed"})).toBeVisible();
  expect(await measure()).toEqual(initial);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
  await manage.click();
  await expect(page).toHaveURL(/\/profile\/achievements\/manage/);
  await expect(page.getByRole("heading",{name:"Achievements Management"})).toBeVisible();
  await expect(page.getByRole("button",{name:"Edit achievement: Battle Ready"})).toBeVisible();
  await page.getByRole("link",{name:"Back to achievements"}).click();
  await expect(manage).toBeVisible();
  await expect(search).toHaveValue("not found");
});

test("achievement administration refuses fallback writes and supports retry",async({page})=>{
  await mock(page,["administrator"]);
  let fail=true;
  await page.route(url=>url.pathname==="/api/admin/achievement-rewards",route=>route.fulfill(fail?{status:503,json:{error:"Configuration unavailable"}}:{json:{achievements:definitions,assignments:{titles:{"battle-ready":"first-deck"},covers:{},avatars:{}}}}));
  await page.goto("/profile/achievements/manage");
  await expect(page.getByRole("alert")).toContainText("Configuration unavailable");
  await expect(page.getByRole("button",{name:"Edit achievement: Battle Ready"})).toHaveCount(0);
  fail=false;
  await page.getByRole("button",{name:"Retry"}).click();
  await expect(page.getByRole("button",{name:"Edit achievement: Battle Ready"})).toBeVisible();
  await page.getByRole("button",{name:"Manage Profile Rewards"}).click();
  await expect(page.getByRole("heading",{name:"Profile Rewards"})).toBeVisible();
  await expect(page.getByRole("navigation",{name:"Reward types"}).getByRole("button")).toHaveCount(3);
  await expect(page.getByRole("navigation",{name:"Achievement categories"})).toHaveCount(0);
  await page.getByRole("button",{name:/Battle Ready: Achievement rewards/}).click();
  await expect(page.getByRole("dialog",{name:"Battle Ready"})).toBeVisible();
  await page.getByRole("button",{name:"Close dialog"}).click();
  await expect(page.getByRole("heading",{name:"Profile Rewards"})).toBeVisible();
});
test("non-administrators cannot open the management workspace",async({page})=>{
  await mock(page);
  await page.goto("/profile/achievements/manage");
  await expect(page.getByRole("heading",{name:"Access denied"})).toBeVisible({timeout:15000});
  await expect(page.getByRole("button",{name:"Edit achievement: Battle Ready"})).toHaveCount(0);
});

test("reward selection is staged, cancelled drafts do not write, and save commits once",async({page})=>{
  await mock(page,["administrator"]);
  let writes=0;
  let configuration={achievements:definitions,assignments:{titles:{"battle-ready":"first-deck"},covers:{},avatars:{}}};
  await page.route(url=>url.pathname==="/api/admin/achievement-rewards",async route=>{
    if(route.request().method()==="POST"){writes++;configuration=route.request().postDataJSON();}
    await route.fulfill({json:configuration});
  });
  await page.goto("/profile/achievements/manage");
  const entry=page.getByRole("button",{name:"Edit achievement: Battle Ready"});
  await entry.click();
  let dialog=page.getByRole("dialog",{name:"Battle Ready",exact:true});
  await dialog.getByRole("button",{name:"Remove reward"}).click();
  expect(writes).toBe(0);
  await dialog.getByRole("button",{name:"Cancel",exact:true}).click();
  await page.getByRole("button",{name:"Discard Changes"}).click();
  await expect(dialog).toHaveCount(0);
  expect(writes).toBe(0);
  await entry.click();
  dialog=page.getByRole("dialog",{name:"Battle Ready",exact:true});
  await dialog.getByRole("button",{name:"Remove reward"}).click();
  await dialog.getByRole("button",{name:"Save Changes",exact:true}).click();
  await page.getByRole("dialog",{name:"Update progression configuration"}).getByRole("button",{name:"Save Changes"}).click();
  await expect(dialog).toHaveCount(0);
  expect(writes).toBe(1);
  expect(configuration.assignments.titles["battle-ready"]).toBeNull();
});
