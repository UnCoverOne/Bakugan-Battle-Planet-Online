import {test,expect,type Page} from "@playwright/test";
async function open(page:Page,mode:"Log In"|"Create Account"="Log In"){
  await page.route(url=>url.pathname==="/api/auth"&&url.search==="",
    route=>route.request().method()==="GET"?route.fulfill({json:{user:null}}):route.fallback());
  await page.route(url=>url.pathname==="/api/lobby/session",route=>route.fulfill({json:{status:"none",accountId:null}}));
  await page.goto("/");
  const trigger=page.getByRole("button",{name:"Open profile menu"});
  await expect(trigger).toBeVisible({timeout:15000});
  await trigger.click();
  await page.getByRole("dialog",{name:"Profile menu",exact:true}).getByRole("button",{name:mode,exact:true}).click();
  const dialog=page.getByRole("dialog",{name:mode,exact:true});
  await expect(dialog).toBeVisible();
  return {dialog,trigger};
}
test("login and registration share a modal with independent inset reveals and no guest footer",async({page})=>{
  const {dialog,trigger}=await open(page);
  await expect(dialog.getByText("Continue as Guest")).toHaveCount(0);
  const viewport=page.viewportSize()!,bounds=await dialog.boundingBox();
  expect(bounds!.width).toBeCloseTo(viewport.width<=850?viewport.width:480,0);
  if(viewport.width<=850)expect(bounds!.height).toBeCloseTo(viewport.height,0);
  await dialog.getByLabel("Email address").fill("fixture@example.invalid");
  const password=dialog.getByLabel("Password",{exact:true});
  await password.fill("example-password");
  const reveal=dialog.getByRole("button",{name:"Show password",exact:true});
  const fieldBounds=await password.boundingBox(),revealBounds=await reveal.boundingBox();
  expect(revealBounds!.x+revealBounds!.width).toBeLessThanOrEqual(fieldBounds!.x+fieldBounds!.width);
  await reveal.click();await expect(password).toHaveAttribute("type","text");
  await dialog.getByRole("button",{name:"Create Account",exact:true}).click();
  const registration=page.getByRole("dialog",{name:"Create Account",exact:true});
  await expect(registration.getByLabel("Email address")).toHaveValue("fixture@example.invalid");
  await expect(registration.getByLabel("Password",{exact:true})).toHaveValue("");
  await expect(registration.getByLabel("Password",{exact:true})).toHaveAttribute("type","password");
  await registration.getByLabel("Password",{exact:true}).fill("example-password");
  await registration.getByLabel("Confirm password",{exact:true}).fill("example-password");
  await registration.getByRole("button",{name:"Show confirm password"}).click();
  await expect(registration.getByLabel("Confirm password",{exact:true})).toHaveAttribute("type","text");
  await expect(registration.getByLabel("Password",{exact:true})).toHaveAttribute("type","password");
  await page.keyboard.press("Escape");
  await expect(registration).toHaveCount(0);
  await expect(trigger).toBeFocused();
});
test("password recovery prevents duplicate requests and acknowledges replacement code before login",async({page})=>{
  let count=0;
  await page.route(url=>url.pathname==="/api/auth",async route=>{
    if(route.request().method()!=="POST")return route.fallback();
    const body=route.request().postDataJSON();
    expect(body.action).toBe("recover-password");expect(body.recoveryCode).toBe("ABCD-EFGH-JKLM-NPQR-STUV");
    count++;
    await new Promise(resolve=>setTimeout(resolve,300));
    await route.fulfill({json:{ok:true}});
  });
  const {dialog}=await open(page);
  await dialog.getByLabel("Email address").fill("fixture@example.invalid");
  await dialog.getByRole("button",{name:"Forgot password?"}).click();
  const reset=page.getByRole("dialog",{name:"Reset Password",exact:true});
  await expect(reset.getByLabel("Email address")).toHaveValue("fixture@example.invalid");
  await reset.getByLabel("Recovery code").fill("abcdefghjklmnpqrstuv");
  await reset.getByLabel("New password",{exact:true}).fill("new-password");
  await reset.getByLabel("Confirm new password",{exact:true}).fill("new-password");
  await reset.getByRole("button",{name:"Reset Password",exact:true}).click();
  await expect(reset.getByRole("button",{name:"Close account window"})).toBeDisabled();
  const saved=page.getByRole("dialog",{name:"Save Recovery Code",exact:true});
  await expect(saved).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(saved).toBeVisible();
  expect(count).toBe(1);
  await saved.getByRole("button",{name:"I Have Saved It"}).click();
  await expect(dialog.getByLabel("Password",{exact:true})).toHaveValue("");
});
