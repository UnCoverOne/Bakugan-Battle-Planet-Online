import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { brawlerNameError, normalizeBrawlerName, validAccountEmail, newPasswordError, safeAccountReturn, transferableGuestLabels } from "../lib/account-access";
import { generateRecoveryCode, normalizeRecoveryCode, validRecoveryCode } from "../lib/recovery-code";
import { rememberPendingRecoveryCode, readPendingRecoveryCode, clearPendingRecoveryCode } from "../lib/pending-recovery-code";
import {accountIntentCopy, clearAccountIntent, isAccountRequiredPage, legacyAccountDestination, profileAccountFeature, readAccountIntent, rememberAccountIntent, type AccountIntent} from "../lib/account-intent";
const read=(path:string)=>readFileSync(new URL("../"+path,import.meta.url),"utf8");

test("registration validation and return destinations",()=>{
  assert.equal(normalizeBrawlerName("  Battle   Brawler  "),"Battle Brawler");
  assert.equal(brawlerNameError("Brawler_7"),"");
  assert.ok(brawlerNameError("administrator"));
  assert.ok(brawlerNameError("a".repeat(21)));
  assert.ok(brawlerNameError("<script>"));
  assert.equal(validAccountEmail(" brawler@example.invalid "),true);
  assert.equal(validAccountEmail("invalid"),false);
  assert.equal(newPasswordError("example-pass","example-pass"),"");
  assert.ok(newPasswordError("example-pass","other-password"));
  assert.ok(newPasswordError("short","short"));
  assert.equal(safeAccountReturn("/profile/achievements","/"),"/profile/achievements");
  for(const path of ["//evil.invalid","/\\evil.invalid","https://evil.invalid","/\n/evil.invalid"])assert.equal(safeAccountReturn(path,"/decks"),"/decks");
  const labels=transferableGuestLabels({hasMeaningfulData:true,deckCount:1,matchCount:0,hasDraft:false,hasActiveMatch:true,profileCustomized:false,settingsCustomized:false,labels:["1 saved deck","1 active match"]});
  assert.deepEqual(labels,["1 saved deck"]);
});
test("recovery code input accepts grouped, ungrouped and lower-case forms",()=>{
  const code=generateRecoveryCode();
  assert.equal(normalizeRecoveryCode(code.toLowerCase().replaceAll("-"," ")),code);
  assert.equal(normalizeRecoveryCode(code.replaceAll("-","")),code);
  assert.equal(validRecoveryCode(code),true);
  assert.equal(validRecoveryCode("invalid"),false);
});
test("one-time registration handoff is identity-bound and works without storage",()=>{
  const code=generateRecoveryCode();
  rememberPendingRecoveryCode("account-a",code);
  assert.equal(readPendingRecoveryCode("account-b"),"");
  assert.equal(readPendingRecoveryCode("account-a"),code);
  clearPendingRecoveryCode("account-b");
  assert.equal(readPendingRecoveryCode("account-a"),code);
  clearPendingRecoveryCode("account-a");
  assert.equal(readPendingRecoveryCode("account-a"),"");
});
test("native account menu uses inset independent password reveals and no redundant guest action",()=>{
  const modal=read("components/application/AccountAccessModal.tsx"),css=read("components/application/AccountAccessModal.module.css"),shell=read("components/application/AppShell.jsx"),controller=read("components/application/GuestExperienceController.tsx"),provider=read("components/application/AppProvider.jsx"),code=read("components/application/RecoveryCodeDialog.tsx");
  assert.match(modal,/dialog\.showModal\(\)/);
  assert.match(modal,/className=\{styles\.passwordField\}/);
  assert.match(modal,/visible\?"eye-off":"eye"/);
  assert.match(css,/\.reveal\{position:absolute/);
  assert.match(css,/padding-inline-end:52px/);
  assert.match(css,/max-width:850px/);
  assert.doesNotMatch(modal,/Continue as Guest|requestAccountAccess\(next\)|className=\{styles\.backdrop\}/);
  assert.doesNotMatch(shell,/AccountAccessModal key=/);
  assert.match(modal,/pending\.current=true/);
  assert.match(modal,/view==="saved"/);
  assert.match(code,/onCancel=\{event=>event\.preventDefault\(\)\}/);
  assert.match(controller,/RecoveryCodeDialog/);
  assert.doesNotMatch(controller,/recovery-code-backdrop|recovery-code-dialog/);
  assert.match(provider,/rememberPendingRecoveryCode\(result\.user\.id, payload\.recoveryCode\)/);
  assert.match(provider,/closeAccountAccess = useCallback\(\(\) => \{ clearAccountIntent\(\)/);
});

test("only explicit contextual entry points preserve pending account actions",()=>{
  const provider=read("components/application/AppProvider.jsx"),shell=read("components/application/AppShell.jsx"),gateway=read("components/application/AccountRequired.tsx");
  assert.match(provider,/requestAccountAccess = useCallback\(\(mode, preserveIntent = false\)/);
  assert.match(provider,/if \(!preserveIntent\) clearAccountIntent\(\)/);
  assert.match(shell,/requestAccountAccess\("login", true\)/);
  assert.match(shell,/requestAccountAccess\("signup", true\)/);
  assert.match(gateway,/requestAccountAccess\(mode, true\)/);
});

test("account page contexts and compatibility destinations are explicit and safe",()=>{
  assert.equal(profileAccountFeature(["records","game","replay"]),"records");
  assert.equal(profileAccountFeature(["achievements"]),"achievements");
  assert.equal(profileAccountFeature([]),"profile");
  assert.equal(accountIntentCopy("collection").title,"Collection");
  assert.equal(isAccountRequiredPage("/profile/records"),true);
  assert.equal(isAccountRequiredPage("/collection"),true);
  assert.equal(isAccountRequiredPage("/brawlers/one"),false);
  assert.equal(isAccountRequiredPage("/leaderboard"),false);
  const intent:AccountIntent={reason:"profile",returnTo:"/profile/records/game/replay?mode=ranked#replay",createdAt:Date.now()};
  assert.equal(legacyAccountDestination("profile",intent),intent.returnTo);
  assert.equal(legacyAccountDestination("achievements",intent),"/profile/achievements");
  assert.equal(legacyAccountDestination("collection",null),"/collection");
  assert.equal(legacyAccountDestination("ranked",null),"/play?mode=ranked");
  assert.equal(legacyAccountDestination("unknown",null),"/profile");
  for(const returnTo of ["//evil.invalid","/profile/../../account","/profile/../decks","https://evil.invalid","/profile/\\evil.invalid"]){
    const value=legacyAccountDestination("profile",{...intent,returnTo});
    assert.equal(value,"/profile");
  }
});
test("context survives blocked session storage and clears when dismissed",()=>{
  const descriptor=Object.getOwnPropertyDescriptor(globalThis,"window");
  Object.defineProperty(globalThis,"window",{configurable:true,value:{get sessionStorage(){throw new Error("blocked");}}});
  try {
    rememberAccountIntent("records",{returnTo:"/profile/records/one/replay?mode=ranked#turn"});
    assert.equal(readAccountIntent()?.returnTo,"/profile/records/one/replay?mode=ranked#turn");
    clearAccountIntent();
    assert.equal(readAccountIntent(),null);
  } finally { if(descriptor)Object.defineProperty(globalThis,"window",descriptor);else Reflect.deleteProperty(globalThis,"window"); }
});
