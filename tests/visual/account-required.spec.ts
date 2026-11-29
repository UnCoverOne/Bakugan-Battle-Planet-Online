import {expect,test} from "@playwright/test";

const routes=[
  {path:"/profile",feature:"profile",title:"Profile"},
  {path:"/profile/achievements?category=battle",feature:"achievements",title:"Achievements"},
  {path:"/profile/records/example/replay?mode=ranked",feature:"records",title:"Match Records"},
  {path:"/collection?collectionTab=cores&page=99&corePage=99",feature:"collection",title:"Collection"},
];
for(const item of routes)test("guest gate preserves "+item.path,async({page})=>{
  await page.route(url=>url.pathname==="/api/auth"&&url.search==="",route=>route.fulfill({json:{user:null}}));
  await page.route(url=>url.pathname==="/api/lobby/session",route=>route.fulfill({json:{status:"none",accountId:null}}));
  await page.goto(item.path);
  const gate=page.locator("[data-account-required='"+item.feature+"']");
  await expect(gate.getByRole("heading",{name:item.title,exact:true})).toBeVisible();
  expect(new URL(page.url()).pathname+new URL(page.url()).search).toBe(item.path);
  await expect(page.getByRole("navigation",{name:"Primary navigation"}).first()).toBeAttached();
  await gate.getByRole("button",{name:"Log In",exact:true}).click();
  await expect(page.getByRole("dialog",{name:"Log In",exact:true})).toBeVisible();
  const intent=await page.evaluate(()=>JSON.parse(sessionStorage.getItem("bbp-account-intent-v1")||"null"));
  expect(intent.returnTo).toBe(item.path);
  await page.keyboard.press("Escape");
  await expect(gate.getByRole("button",{name:"Log In",exact:true})).toBeFocused();
  await gate.getByRole("button",{name:"Create Account",exact:true}).click();
  await expect(page.getByRole("dialog",{name:"Create Account",exact:true})).toBeVisible();
  await page.keyboard.press("Escape");
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
});

test("legacy gateway redirects to the requested feature; Ranked uses actionable inline gate",async({page})=>{
  await page.route(url=>url.pathname==="/api/auth"&&url.search==="",route=>route.fulfill({json:{user:null}}));
  await page.route(url=>url.pathname==="/api/lobby/session",route=>route.fulfill({json:{status:"none",accountId:null}}));
  await page.goto("/account?feature=achievements");
  await expect(page.locator('[data-account-required="achievements"]')).toBeVisible();
  await expect(page).toHaveURL(/\/profile\/achievements$/);
  await page.goto("/play?mode=ranked");
  const gate=page.locator('[data-account-required="ranked"]');
  await expect(gate).toBeVisible();
  await expect(page.getByRole("button",{name:"Create Lobby",exact:true})).toHaveCount(0);
  await gate.getByRole("button",{name:"Log In",exact:true}).click();
  await expect(page.getByRole("dialog",{name:"Log In",exact:true})).toBeVisible();
  expect(await page.evaluate(()=>JSON.parse(sessionStorage.getItem("bbp-account-intent-v1")||"null").returnTo)).toBe("/play?mode=ranked");
});

test("login reveals protected collection at the requested destination",async({page})=>{
  const user={id:"account-required-fixture",email:"fixture@example.invalid",displayName:"GateTester",faction:"Aquos",createdAt:1700000000000,roles:[]};
  const data={schemaVersion:1,profile:{name:user.displayName,faction:user.faction,avatar:"",titleId:"battle-ready",signedIn:true},collection:{}};
  const destination="/collection?collectionTab=cores";
  let authenticated=false;
  await page.route(url=>url.pathname==="/api/auth",async route=>{
    if(route.request().method()==="POST"){
      const body=route.request().postDataJSON();
      expect(body.action).toBe("login");
      expect(body.returnTo).toBe(destination);
      authenticated=true;
    }
    await route.fulfill({json:{user:authenticated?user:null}});
  });
  await page.route(url=>url.pathname==="/api/user-data",route=>route.fulfill({json:{data,updatedAt:1700000000000,revisions:{},resetVersion:0}}));
  await page.route(url=>url.pathname==="/api/lobby/session",route=>route.fulfill({json:{status:"none",accountId:authenticated?user.id:null}}));
  await page.route(url=>url.pathname==="/api/social",route=>route.fulfill({json:{snapshot:{selfPresence:{kind:"online",away:false},friends:[],incomingRequests:[],outgoingRequests:[],onlineBrawlers:[],offlineBrawlers:[],invitations:[],activeLobby:null,unreadCount:0}}}));
  await page.route(url=>url.pathname==="/api/social/messages",route=>route.fulfill({json:{inbox:{conversations:[],blockedIds:[],unreadCount:0}}}));
  await page.routeWebSocket("**/api/social/socket",ws=>ws.send(JSON.stringify({type:"presence.snapshot"})));
  await page.goto(destination);
  const gate=page.locator('[data-account-required="collection"]');
  await gate.getByRole("button",{name:"Log In",exact:true}).click();
  const dialog=page.getByRole("dialog",{name:"Log In",exact:true});
  await dialog.getByLabel("Email address").fill(user.email);
  await dialog.getByLabel("Password",{exact:true}).fill("example-password");
  await dialog.getByRole("button",{name:"Log In",exact:true}).click();
  await expect(gate).toHaveCount(0);
  await expect(page.locator("[data-cores-gallery]")).toBeVisible({timeout:15000});
  expect(new URL(page.url()).pathname+new URL(page.url()).search).toBe(destination);
});
