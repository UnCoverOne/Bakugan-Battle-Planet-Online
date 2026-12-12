import {expect,test} from "@playwright/test";

test("guest social drawer follows the responsive shell and closes via Escape",async({page})=>{
  await page.emulateMedia({colorScheme:"dark",reducedMotion:"reduce"});
  await page.goto("/");
  const trigger=page.getByRole("button",{name:"Social menu",exact:true});
  await expect(trigger).toBeVisible({timeout:15000});
  await trigger.click();
  const dialog=page.getByRole("dialog",{name:"Social",exact:true});
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("heading",{name:"Connect with Brawlers"})).toBeVisible();
  await expect(dialog.getByRole("button",{name:"Log In",exact:true})).toBeVisible();
  await expect(dialog.getByRole("button",{name:"Create Account",exact:true})).toBeVisible();
  const bounds=await dialog.boundingBox(),viewport=page.viewportSize();
  expect(bounds).not.toBeNull();expect(viewport).not.toBeNull();
  expect(bounds!.width).toBeCloseTo(viewport!.width<=850?viewport!.width:420,0);
  expect(bounds!.x+bounds!.width).toBeCloseTo(viewport!.width,0);
  expect(bounds!.height).toBeCloseTo(viewport!.height,0);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await trigger.click();
  await dialog.getByRole("button",{name:"Close social menu"}).click();
  await expect(dialog).toHaveCount(0);
});

test("invitations recover independently during a presence outage and expire locally",async({page})=>{
  const user={id:"recipient",displayName:"Recipient",email:"player@example.invalid",faction:"Aquos",roles:[],createdAt:1700000000000};
  const data={schemaVersion:1,profile:{name:user.displayName,faction:user.faction,avatar:"",titleId:"battle-ready",signedIn:true}};
  await page.route("**/api/auth",route=>route.fulfill({json:{user}}));
  await page.route("**/api/user-data*",route=>route.fulfill({json:{data,updatedAt:1700000000000,revisions:{},resetVersion:0}}));
  await page.route("**/api/lobby/session*",route=>route.fulfill({json:{status:"none",accountId:user.id}}));
  await page.route("**/api/social/messages*",route=>route.fulfill({json:{inbox:{conversations:[],blockedIds:[],unreadCount:0}}}));
  let available=false;
  await page.route(url=>url.pathname==="/api/social",route=>{
    if(!available||new URL(route.request().url()).searchParams.get("action")!=="invitations")
      return route.fulfill({status:503,json:{error:"Presence unavailable"}});
    return route.fulfill({json:{accountId:user.id,invitations:[{
      id:"invite",inviter:{userId:"host",displayName:"Test Host",faction:"Aquos"},format:"bo1",
      rulesFormat:"standard",availability:"open",expiresAt:Date.now()+3000,
    }]}});
  });
  await page.routeWebSocket("**/api/social/socket",ws=>ws.send(JSON.stringify({type:"presence.snapshot"})));
  await page.goto("/");
  await page.getByRole("button",{name:"Social menu"}).click();
  const dialog=page.getByRole("dialog",{name:"Social",exact:true});
  await dialog.getByRole("button",{name:/Requests/}).click();
  const failure=dialog.getByRole("status").filter({hasText:"Could not refresh invitations"});
  await expect(failure).toBeVisible();
  available=true;
  await failure.getByRole("button",{name:"Retry"}).click();
  await expect(dialog.getByRole("button",{name:"Join lobby"})).toBeVisible();
  await expect(dialog.getByText("No lobby invitations.")).toBeVisible();
});
