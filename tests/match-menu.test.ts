import assert from "node:assert/strict";
import test from "node:test";
import {readFileSync} from "node:fs";
import ts from "typescript";

const read=(path:string)=>readFileSync(new URL("../"+path,import.meta.url),"utf8");
const menu=read("components/gameplay/GameMenuHud.tsx");
const css=read("components/gameplay/GameMenuHud.module.css");
const client=read("components/gameplay/GameplayClient.tsx");
const lobby=read("components/routes/ManagedLobby.tsx");
const session=read("components/application/LobbySessionProvider.tsx");
const confirmation=read("components/application/ConfirmationDialog.tsx");
const confirmationCss=read("components/application/ConfirmationDialog.module.css");

test("match menu groups gameplay, permitted administration and separate settings in order",()=>{
  const gameplay=menu.indexOf('aria-label="Gameplay"');
  const resume=menu.indexOf("Resume Match",gameplay);
  const returnToLobby=menu.indexOf("Return to Lobby",resume);
  const concede=menu.indexOf('name="flag"',returnToLobby);
  const administration=menu.indexOf('aria-label="Administration"',concede);
  const footer=menu.indexOf('<footer className={styles.settings}>',administration);
  assert.ok(gameplay>=0&&gameplay<resume&&resume<returnToLobby&&returnToLobby<concede&&concede<administration&&administration<footer);
  assert.ok(menu.includes('{!completed&&<button ref={concedeButton}'));
  assert.ok(menu.includes('(trainingAdmin||canDownload)&&'));
  assert.ok(menu.includes('administrator&&Boolean(onDownloadLog)'));
  assert.ok(menu.includes('trainingAiOpponent(match,playerId)'));
  assert.ok(menu.includes('openSettings(trigger.current)'));
  assert.ok(menu.includes('{keepOpen:true}'));
  assert.match(menu,/name="undo-2"/);
});

test("return to lobby is neutral, guarded navigation and keeps the active game resumable",()=>{
  const row=menu.split("\n").find(line=>line.includes("Return to Lobby"))??"";
  assert.match(row,/\{!completed&&<button/);
  assert.ok(row.includes("disabled={busy||!onReturnToLobby}"));
  assert.ok(row.includes("action(onReturnToLobby)"));
  assert.ok(row.includes('name="arrow-left"'));
  assert.doesNotMatch(row,/data-danger|confirm:true|onConcede/);
  assert.ok(client.includes("const {returnToLobby}=useLobbySession()"));
  assert.ok(client.includes("onReturnToLobby={completed||placementLocked||rollPresentationPending||commandPending||dragActive||boardChoice||choiceBlocked?undefined:returnToLobby}"));
  assert.match(session,/const returnToLobby=useCallback\(async\(\)=>\{[^}]*await flushTraining\(\);[^}]*router\.push\("\/play\/lobby"\)/);
  assert.match(lobby,/onClick=\{session\.returnToGame\}>Return to Game/);
});

test("match menu is centered on desktop and fills narrow screens with a separate footer",()=>{
  assert.match(css,/\.drawer\{[^}]*inset:0;margin:auto;[^}]*width:min\(400px,calc\(100vw - 32px\)\)/);
  assert.match(css,/\.content\{[^}]*overflow:auto/);
  assert.match(css,/@media\(max-width:850px\)\{\s*\.drawer\{[^}]*width:100%;height:100dvh/);
  assert.match(css,/\.settings\{margin-top:auto\}/);
  assert.match(css,/\.row\[data-danger=true\][^\n]*var\(--bb-pyrus-border\)/);
  assert.match(menu,/dialog\.showModal\(\)/);
  assert.match(menu,/onCancel=\{event=>\{event\.preventDefault\(\);if\(!actionPending\.current\)close\(\)/);
});

test("concession requires shared confirmation before the operation and restores focus on cancellation",()=>{
  assert.ok(menu.includes('action(onConcede,{confirm:true})'));
  const accepted=menu.indexOf('const accepted=await confirmAction(');
  const guard=menu.indexOf('if(!accepted||completedRef.current)',accepted);
  const execute=menu.indexOf('await operation()',guard);
  assert.ok(accepted>=0&&accepted<guard&&guard<execute);
  assert.ok(menu.slice(guard,execute).includes('return;'));
  assert.ok(menu.slice(guard,execute).includes('concedeButton.current??closeButton.current'));
  assert.ok(menu.includes('if(actionPending.current)return;'));
  assert.ok(menu.includes('actionPending.current=true'));
  assert.ok(confirmation.includes('dialog.showModal();cancelRef.current?.focus()'));
  assert.match(confirmationCss,/width:min\(420px,calc\(100% - 32px\)\)/);
});

test("menu and shared flag glyph parse as valid TSX",()=>{
  for(const path of ["components/gameplay/GameMenuHud.tsx","components/gameplay/GameplayClient.tsx","components/design-system/lucide/features.tsx"]){
    const result=ts.transpileModule(read(path),{fileName:path,reportDiagnostics:true,compilerOptions:{jsx:ts.JsxEmit.Preserve,target:ts.ScriptTarget.ESNext,module:ts.ModuleKind.ESNext}});
    assert.deepEqual((result.diagnostics??[]).filter(d=>d.category===ts.DiagnosticCategory.Error).map(d=>ts.flattenDiagnosticMessageText(d.messageText,"\n")),[],path);
  }
});
