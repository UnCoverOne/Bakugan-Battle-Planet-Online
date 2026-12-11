import type {Page} from "@playwright/test";

// Keep the real server-side role check and worker. Mock only unrelated
// account/social hydration because the local vinext bridge has a known JSON
// decoding issue in the existing Control Center browser tests.
export async function hydrateAdministrator(page:Page){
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
