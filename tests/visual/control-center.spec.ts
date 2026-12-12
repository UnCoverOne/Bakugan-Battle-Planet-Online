import {test,expect} from "@playwright/test";
import {hydrateAdministrator} from "./fixtures/admin-hydration";
test("authorized Control Center navigation stays in one row on wide and narrow screens",async({page,context,baseURL})=>{
 test.setTimeout(90000);
 await context.addCookies([{name:"bbp_session",value:"control-center-local-fixture",url:baseURL!}]);
 await hydrateAdministrator(page);
 await page.goto("/admin?tab=inbox");
 const nav=page.getByRole("navigation",{name:"Administrator sections"});
 await expect(nav.getByRole("link")).toHaveCount(7,{timeout:30000});
 const labels=["Inbox","Decks","Ranked","Brawlers","Music","Testing","Audit"];
 for(const width of [320,390,768,1440]){
  await page.setViewportSize({width,height:900});
  await expect.poll(async()=>{const rects=await nav.getByRole("link").evaluateAll(els=>els.map(el=>{const r=el.getBoundingClientRect();return {x:r.x,y:r.y,right:r.right,width:r.width};}));return rects.filter(r=>r.width<=0||r.x<0||r.right>width+1||Math.abs(r.y-rects[0].y)>=1);}).toEqual([]);
  for(const label of labels)await expect(nav.getByRole("link",{name:label,exact:true})).toBeVisible();
 }
 const report=page.getByRole("button").filter({hasText:"Control Center fixture report"});
 await expect(report).toBeVisible({timeout:30000});
 await report.click();
 const status=page.getByLabel("Review status");
 const previous=await status.inputValue();
 const next=previous==="pending"?"in_review":"pending";
 const auditUrl="/api/admin/audit?category=Inbox&resource=f1000000-0000-4000-8000-000000000001";
 type ReviewEvent={id:string;before?:{status?:string};after?:{status?:string}};
 const readAudit=async():Promise<ReviewEvent[]>=>{
  const response=await page.request.get(auditUrl);
  expect(response.ok()).toBe(true);
  return (await response.json()).events;
 };
 const existing=new Set((await readAudit()).map(event=>event.id));
 await status.selectOption(next);
 await expect(page.getByText("Review status saved.")).toBeVisible();
 await expect(status).toHaveValue(next);
 expect((await readAudit()).some(event=>!existing.has(event.id)&&event.before?.status===previous&&event.after?.status===next)).toBe(true);
 for(const label of labels.slice(1)){
  await nav.getByRole("link",{name:label,exact:true}).click();
  await expect(nav.getByRole("link",{name:label,exact:true})).toHaveAttribute("aria-current","page");
 }
 const users=await page.request.get("/api/admin?section=users&page=2");
 expect(users.ok()).toBe(true);const data=await users.json();
 expect(data.total).toBeGreaterThan(40);expect(data.page).toBe(2);expect(data.users.length).toBeLessThanOrEqual(40);
 await context.clearCookies();
 expect((await page.request.get("/api/admin?section=users")).ok()).toBe(false);
});
