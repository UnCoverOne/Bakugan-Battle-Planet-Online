import {expect,test} from "@playwright/test";
import {packSocialSnapshot} from "../../lib/social-snapshot-transport";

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
  let available=false,expiry=0;
  await page.route(url=>url.pathname==="/api/social",route=>{
    const action=new URL(route.request().url()).searchParams.get("action");
    if(action==="snapshot")return route.fulfill({json:{compact:packSocialSnapshot({
      selfPresence:{kind:"offline"},friends:[],incomingRequests:[],outgoingRequests:[],
      onlineBrawlers:[],offlineBrawlers:[],activeLobby:null,unreadCount:0,
    },1,null)}});
    if(action!=="invitations")return route.fulfill({status:503,json:{error:"Presence unavailable"}});
    if(!available)return route.fulfill({status:503,json:{error:"Presence unavailable"}});
    return route.fulfill({json:{accountId:user.id,serverTime:Date.now(),outgoing:[],invitations:[{
      id:"invite",lobbyCode:"ABC234",mode:"casual",meta:"unlimited",createdAt:Date.now(),inviter:{userId:"host",displayName:"Test Host",faction:"Aquos"},format:"bo1",
      rulesFormat:"standard",availability:"open",expiresAt:expiry,
    }]}});
  });
  await page.routeWebSocket("**/api/social/socket",ws=>ws.send(JSON.stringify({type:"presence.snapshot"})));
  await page.goto("/");
  await page.getByRole("button",{name:"Social menu"}).click();
  const dialog=page.getByRole("dialog",{name:"Social",exact:true});
  await dialog.getByRole("button",{name:/Requests/}).click();
  const failure=dialog.getByRole("status").filter({hasText:"Presence unavailable"});
  await expect(failure).toBeVisible();
  available=true;expiry=Date.now()+4000;
  await failure.getByRole("button",{name:"Retry"}).click();
  await expect(dialog.getByRole("button",{name:"Join lobby"})).toBeVisible();
  await expect(dialog.getByText("No incoming lobby invitations.")).toBeVisible({timeout:10_000});
});



test("hidden account invitations work in both directions without directory discovery",async({browser,baseURL})=>{
  const host=await browser.newContext({baseURL}),guest=await browser.newContext({baseURL});
  try{
    await host.addCookies([{name:"bbp_session",value:"invitation-local-cc-41",url:baseURL!}]);
    await guest.addCookies([{name:"bbp_session",value:"invitation-local-cc-42",url:baseURL!}]);
    const directory=await guest.request.get("/api/social?action=snapshot");
    expect(directory.ok(),await directory.text()).toBeTruthy();
    const snapshot=(await directory.json()).snapshot;
    expect([...snapshot.friends,...snapshot.onlineBrawlers,...snapshot.offlineBrawlers].some((account:{userId:string})=>account.userId==="cc-41")).toBe(false);
    const created=await host.request.post("/api/lobby/session",{data:{action:"create",commandId:crypto.randomUUID(),mode:"casual",structure:"bo1"}});
    expect(created.ok(),await created.text()).toBeTruthy();
    const lobby=await created.json();
    const page=await host.newPage();
    await page.goto("/");
    await page.getByRole("button",{name:/^Social menu/}).click();
    const drawer=page.getByRole("dialog",{name:"Social",exact:true});
    await drawer.getByRole("searchbox",{name:"Search Brawlers"}).fill("Fixture Brawler 42");
    await drawer.getByRole("button",{name:"Options for Fixture Brawler 42"}).click();
    const sent=page.waitForResponse(response=>response.url().endsWith("/api/social")&&response.request().method()==="POST");
    await drawer.getByRole("button",{name:"Invite to lobby",exact:true}).click();
    const response=await sent;
    expect(response.ok(),await response.text()).toBeTruthy();
    const receipt=await response.json();
    expect(receipt.invitation.lobbyCode).toBe(lobby.lobby.code);
    await drawer.getByRole("button",{name:/Requests/}).click();
    await expect(drawer.getByText("Fixture Brawler 42",{exact:true})).toBeVisible();
    const recipient=await guest.newPage();
    await recipient.goto("/");
    await recipient.getByRole("button",{name:/^Social menu/}).click();
    const inbox=recipient.getByRole("dialog",{name:"Social",exact:true});
    await inbox.getByRole("button",{name:/Requests/}).click();
    await expect(inbox.getByText("Fixture Brawler 41",{exact:true})).toBeVisible({timeout:15000});
    const accepted=recipient.waitForResponse(r=>r.url().endsWith("/api/social")&&r.request().method()==="POST");
    await inbox.getByRole("button",{name:"Join lobby"}).click();
    const acceptance=await accepted;
    expect(acceptance.ok(),await acceptance.text()).toBeTruthy();
    // Retry only a transport-level ECONNRESET on this idempotent read.
    const membership=await guest.request.get("/api/lobby/session",{maxRetries:2});
    expect(membership.ok(),await membership.text()).toBeTruthy();
    expect((await membership.json()).lobby.id).toBe(lobby.lobby.id);
    await expect.poll(async()=>{const r=await host.request.get("/api/social?action=invitations");return (await r.json()).outgoing?.length;}).toBe(0);
    // Leave the first lobby, then invite the hidden account by its known profile.
    for(const context of [guest,host]){
      const current=await context.request.get("/api/lobby/session");
      const state=await current.json();
      const left=await context.request.post("/api/lobby/session",{data:{action:"leave",membershipId:state.membership.id}});
      expect(left.ok(),await left.text()).toBeTruthy();
    }
    const reverse=await guest.request.post("/api/lobby/session",{data:{action:"create",commandId:crypto.randomUUID(),mode:"casual",structure:"bo1"}});
    expect(reverse.ok(),await reverse.text()).toBeTruthy();
    await recipient.goto("/brawlers/cc-41");
    await recipient.getByRole("button",{name:"Options for Fixture Brawler 41"}).click();
    const reverseSent=recipient.waitForResponse(r=>r.url().endsWith("/api/social")&&r.request().method()==="POST");
    await recipient.getByRole("button",{name:"Invite to lobby",exact:true}).click();
    const reverseResponse=await reverseSent;
    expect(reverseResponse.ok(),await reverseResponse.text()).toBeTruthy();
    const reverseReceipt=await reverseResponse.json();
    const hiddenInbox=await host.request.get("/api/social?action=invitations");
    expect((await hiddenInbox.json()).invitations[0].id).toBe(reverseReceipt.invitation.id);
    const joined=await host.request.post("/api/social",{data:{action:"accept-invite",inviteId:reverseReceipt.invitation.id}});
    expect(joined.ok(),await joined.text()).toBeTruthy();
  }finally{
    for(const context of [guest,host]){
      const current=await context.request.get("/api/lobby/session").catch(()=>null);
      if(current?.ok()){const state=await current.json();if(state.membership?.id)await context.request.post("/api/lobby/session",{data:{action:"leave",membershipId:state.membership.id}});}
      await context.close();
    }
  }
});

