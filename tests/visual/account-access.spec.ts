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
test("email recovery prevents duplicate sends, verifies a six-digit code and returns to login",async({page})=>{
  let requests=0,resets=0;
  await page.route(url=>url.pathname==="/api/auth",async route=>{
    if(route.request().method()!=="POST")return route.fallback();
    const body=route.request().postDataJSON() as {action:string;email?:string;code?:string;newPassword?:string};
    expect(body.email).toBe("fixture@example.invalid");
    if(body.action==="request-password-reset"){
      requests++;
      await new Promise(resolve=>setTimeout(resolve,300));
    }else if(body.action==="reset-password-with-email-code"){
      resets++;
      expect(body.code).toBe("123456");
      expect(body.newPassword).toBe("new-password-123");
      await new Promise(resolve=>setTimeout(resolve,300));
    }else throw new Error("Unexpected authentication action: "+body.action);
    await route.fulfill({json:{ok:true}});
  });
  const {dialog}=await open(page);
  await dialog.getByLabel("Email address").fill("fixture@example.invalid");
  await dialog.getByRole("button",{name:"Forgot password?"}).click();
  const reset=page.getByRole("dialog",{name:"Reset Password",exact:true});
  await expect(reset.getByLabel("Email address")).toHaveValue("fixture@example.invalid");
  const send=reset.getByRole("button",{name:"Send Reset Code",exact:true});
  await send.click();
  await expect(reset.getByRole("button",{name:"Close account window"})).toBeDisabled();
  // After completion the submit action changes from Send Reset Code to
  // Reset Password; the old button must no longer appear.
  await expect(reset.getByLabel("Six-digit email code")).toBeVisible();
  await expect(reset.getByRole("button",{name:"Send Reset Code",exact:true})).toHaveCount(0);
  expect(requests).toBe(1);
  await expect(reset.getByText(/six-digit code has been emailed/i)).toBeVisible();
  // Keep the malformed input within the native six-character maximum;
  // the browser must not truncate valid digits before React can sanitize it.
  await reset.getByLabel("Six-digit email code").fill("12a345");
  await expect(reset.getByLabel("Six-digit email code")).toHaveValue("12345");
  await reset.getByLabel("Six-digit email code").fill("123456");
  await expect(reset.getByLabel("Six-digit email code")).toHaveValue("123456");
  await reset.getByLabel("New password",{exact:true}).fill("new-password-123");
  await reset.getByLabel("Confirm new password",{exact:true}).fill("new-password-123");
  await reset.getByRole("button",{name:"Reset Password",exact:true}).click();
  await expect(reset.getByRole("button",{name:"Close account window"})).toBeDisabled();
  await expect(page.getByRole("dialog",{name:"Log In",exact:true})).toBeVisible();
  await expect(dialog.getByLabel("Password",{exact:true})).toHaveValue("");
  expect(requests).toBe(1);
  expect(resets).toBe(1);
});
