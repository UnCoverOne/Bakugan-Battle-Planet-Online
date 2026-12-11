import {expect,test,type Page} from "@playwright/test";

// Keep the real server-side role check and worker. Mock only unrelated
// account/social hydration because the local vinext bridge has a known JSON
// decoding issue in the existing Control Center browser tests.
async function hydrateAdministrator(page:Page){
 const user={id:"cc-0",email:"cc-0@example.invalid",displayName:"Fixture Brawler 0",faction:"Pyrus",createdAt:1000,roles:["administrator"]};
 const data={schemaVersion:1,profile:{name:user.displayName,faction:user.faction,avatar:"",titleId:"battle-planet-brawler",signedIn:true},decks:[]};
 await page.route(url=>url.pathname==="/api/auth",route=>route.fulfill({json:{user}}));
 await page.route(url=>url.pathname==="/api/user-data",route=>route.fulfill({json:{data,updatedAt:1000,revisions:{},resetVersion:0}}));
 await page.route(url=>url.pathname==="/api/user-data/history",route=>route.fulfill({json:{history:[],resetVersion:0}}));
 await page.route(url=>url.pathname==="/api/lobby/session",route=>route.fulfill({json:{status:"none",accountId:user.id}}));
 await page.route(url=>url.pathname==="/api/social",route=>route.fulfill({json:{snapshot:{selfPresence:{kind:"lobby",mode:"ranked",away:false},friends:[],incomingRequests:[],outgoingRequests:[],onlineBrawlers:[],offlineBrawlers:[],invitations:[],activeLobby:null,unreadCount:0}}}));
 await page.route(url=>url.pathname==="/api/social/messages",route=>route.fulfill({json:{inbox:{conversations:[],blockedIds:[],unreadCount:0}}}));
 await page.routeWebSocket("**/api/social/socket",ws=>ws.send(JSON.stringify({type:"presence.snapshot"})));
 await page.route(url=>url.pathname==="/api/profile-rewards",route=>route.fulfill({json:{achievements:[],assignments:{titles:{},covers:{},avatars:{}}}}));
 await page.route(url=>url.pathname==="/api/admin"&&url.searchParams.get("section")==="ai-visibility",route=>route.fulfill({json:{revealAiCards:false}}));
}
test("administrator test opening is deterministic and independent on each viewport",async({page,context,baseURL},testInfo)=>{
 test.setTimeout(100000);
 await context.addCookies([{name:"bbp_session",value:"control-center-local-fixture",url:baseURL!}]);
 await hydrateAdministrator(page);
 const forbidden:string[]=[];
 page.on("request",request=>{if(request.method()!=="GET"&&/\/api\/(?:match|lobby|replay|ranked)(?:\/|\?|$)/.test(request.url()))forbidden.push(request.url());});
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
 await page.goto("/game-screen-lab");await expect(page).toHaveURL(/\/admin\?tab=testing$/);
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
 const workspace=page.getByRole("region",{name:"Gameplay testing workspace"}),setup=workspace.getByRole("complementary",{name:"Scenario setup"});
 await expect(setup).toBeVisible({timeout:45000});
 await setup.getByRole("textbox",{name:"Scenario name"}).fill("Power checkpoint");
 await setup.getByRole("spinbutton",{name:"Turn",exact:true}).fill("0");
 await setup.getByRole("button",{name:"Apply setup"}).click();
 await expect(setup.getByRole("alert")).toContainText("Turn");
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