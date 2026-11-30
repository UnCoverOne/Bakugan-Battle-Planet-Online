import assert from "node:assert/strict";
import {readFileSync,existsSync} from "node:fs";
import test from "node:test";
import {lobbyRequestIdentityMatches} from "../lib/lobby-session";
const read=(path:string)=>readFileSync(path,"utf8");
test("stale requests cannot switch account or guest scope",()=>{
  const account={kind:"account",id:"a"} as const,guest={kind:"guest",id:"g"} as const;
  assert.equal(lobbyRequestIdentityMatches("account:a",account),true);
  assert.equal(lobbyRequestIdentityMatches("account:b",account),false);
  assert.equal(lobbyRequestIdentityMatches("guest",account),false);
  assert.equal(lobbyRequestIdentityMatches("account:a",guest),false);
  assert.equal(lobbyRequestIdentityMatches("guest",guest),true);
  assert.equal(lobbyRequestIdentityMatches("guest",null),true);
  assert.equal(lobbyRequestIdentityMatches(null,account),true);
  assert.match(read("app/api/lobby/session/route.ts"),/lobbyRequestIdentityMatches\(expected,identities.primary\)/);
  assert.match(read("lib/lobby-identity-server.ts"),/user \? \{ kind: "account", id: user.id \} : await resolveGuestIdentity/);
});
test("shared loading and system states do not require the application provider",()=>{
  for(const name of ["StateLayout","LoadingIndicator","LoadingScreen","SystemState","ConfirmationDialog"]){
    const source=read("components/application/"+name+".tsx");
    assert.doesNotMatch(source,/useAppFields|useLobbySession|from ["'][^"']*AppProvider/);
  }
  for(const path of ["app/loading.tsx","app/(workspace)/loading.tsx","components/routes/MatchRuntime.tsx","components/application/AppShell.jsx"])assert.match(read(path),/<LoadingScreen/);
  assert.match(read("components/application/AccountRequired.tsx"),/<StateLayout/);
  assert.equal(existsSync("components/application/AccountRequired.module.css"),false);
  assert.doesNotMatch(read("components/application/StateLayout.module.css"),/border:|box-shadow:|background:/);
  const css=read("components/application/LoadingIndicator.module.css");
  assert.match(css,/prefers-reduced-motion:reduce/);
  assert.match(css,/data-motion=reduced/);
});
test("confirmation is native, defaults to cancel, and is invalidated on scope change",()=>{
  const dialog=read("components/application/ConfirmationDialog.tsx"),provider=read("components/application/ConfirmationProvider.tsx");
  assert.match(dialog,/showModal\(\)/);
  assert.match(dialog,/cancelRef.current\?\.focus\(\)/);
  assert.match(dialog,/onCancel=/);
  assert.match(provider,/pending.current.scope!==scope\)finish\(false\)/);
  assert.match(read("components/application/SystemState.tsx"),/dialog.showModal\(\)/);
});
