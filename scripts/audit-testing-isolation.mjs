import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";

const read = file => readFileSync(file, "utf8");
const parse = file => ts.createSourceFile(file, read(file), ts.ScriptTarget.Latest, true);
const workingTree = (...roots) => [...new Set(execFileSync("git", [
  "ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", ...roots,
], { encoding: "utf8" }).split("\0"))].filter(file => /\.[jt]sx?$/.test(file) && existsSync(file));

const errors = [];
const workspace = workingTree("lib/testing", "components/testing", "app/(workspace)/admin/testing");
if (!workspace.length) throw Error("Testing implementation not found.");
for (const file of workspace) {
  const source = read(file);
  if ((file !== "lib/testing/browser-library.ts" && /\blocalStorage\b/.test(source)) ||
      /\b(?:installManagedMatch|clearManagedMatch|setMatch|setReplay|finalizeTrainingResult|flushTraining|applyCardOverrides|matchStore|GameplayRuntime|MatchStateCoordinator|fetch|WebSocket)\b|bbp-active-match-v1|bbp-player-id|\/api\/(?:game|match|lobby|replay|user-data)/.test(source)) {
    errors.push(file + ": prohibited live runtime or persistence dependency.");
  }
}

function verifyRedirect(file, destination) {
  const [dependency, handler, ...extra] = parse(file).statements;
  const [statement, ...rest] = handler?.body?.statements ?? [];
  const call = statement?.expression;
  if (dependency?.moduleSpecifier?.text !== "next/navigation" || extra.length || rest.length ||
      !call || !ts.isCallExpression(call) || call.expression.getText() !== "redirect" ||
      call.arguments.length !== 1 || call.arguments[0].text !== destination) {
    errors.push(file + ": retired route must contain only its compatibility redirect.");
  }
}
verifyRedirect("app/game-screen-lab/page.tsx", "/admin?tab=testing");
verifyRedirect("app/game-screen-lab/card/page.tsx", "/admin/testing");
for (const file of workingTree("app", "components", "lib")) {
  if (/CardTestHandoff/.test(file) || /bbp-card-test-handoff-v1|["'`]\/game-screen-lab/.test(read(file))) {
    errors.push(file + ": retired lab or handoff reference.");
  }
}

const sharedPresentation = [
  "components/replay/ReplayBattlefield.tsx",
  "components/game-screen-v2/animation/GameplayAnimationProvider.tsx",
  ...["BakuCorePresentation", "AlternateWinPresentationLayer", "BrawlExperienceLayer", "PhaseTransitionLayer"]
    .map(name => "components/game-screen-v2/" + name + ".tsx"),
];
for (const file of sharedPresentation) {
  if (/\b(?:matchStore|useMatchSelector|readMatchStore|localStorage|sessionStorage|writeCoordinatedMatch)\b/.test(read(file))) {
    errors.push(file + ": shared snapshot presentation depends on live state or persistence.");
  }
}

const worker = "lib/testing/session.worker.ts";
const seen = new Set();
const startup = new Set();
const options = { moduleResolution: ts.ModuleResolutionKind.Bundler, baseUrl: ".", paths: { "@/*": ["./*"] }, jsx: ts.JsxEmit.Preserve };
const cache = ts.createModuleResolutionCache(process.cwd(), name => name, options);
function auditWorker(file, eager) {
  const visited = eager ? startup : seen;
  if (visited.has(file)) return;
  visited.add(file);
  const source = parse(file);
  if (/^(?:app|components|worker)\/|\/(?:replay-testing-client|browser-library|testing-handoff|account-server|replay-archive-server|replay-local-store)\./.test(file)) {
    errors.push(file + ": test worker depends on application I/O.");
  }
  if (eager && /\/(?:opponentAi[^/]*|testing\/(?:ai|simulation))\.[jt]s$/.test(file)) {
    errors.push(file + ": planner and simulation must load on demand.");
  }
  function follow(specifier, lazy = false) {
    if (!specifier || !ts.isStringLiteral(specifier)) return;
    const target = ts.resolveModuleName(specifier.text, file, options, ts.sys, cache).resolvedModule;
    if (target && !target.isExternalLibraryImport) {
      auditWorker(path.relative(process.cwd(), target.resolvedFileName), eager && !lazy);
    }
  }
  function visit(node) {
    if (ts.isImportDeclaration(node) && !node.importClause?.isTypeOnly) follow(node.moduleSpecifier);
    if (ts.isExportDeclaration(node) && !node.isTypeOnly) follow(node.moduleSpecifier);
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) follow(node.arguments[0], true);
    ts.forEachChild(node, visit);
  }
  visit(source);
}
auditWorker(worker, true);

const checkpoint = "app/api/replays/test-checkpoint/route.ts";
if (!read(checkpoint).includes("accountIsAdministrator(user)") ||
    !read(checkpoint).includes("p.user_id = ?") ||
    parse(checkpoint).statements.some(node => ts.isFunctionDeclaration(node) && /^(?:POST|PUT|PATCH|DELETE)$/.test(node.name?.text ?? ""))) {
  errors.push(checkpoint + ": replay checkpoint must be a read authorized for the administrator and participant.");
}
if (!read("app/(workspace)/admin/testing/page.tsx").includes('user?.roles.includes("administrator")')) errors.push("Server authorization missing.");
if (!read("components/testing/TestingWorkspace.tsx").includes('authUser?.roles?.includes("administrator")')) errors.push("Client authorization missing.");

if (errors.length) throw Error(errors.join("\n"));
console.log("Testing isolation and retirement audit passed (" + workspace.length + " workspace files, " + new Set([...startup, ...seen]).size + " worker dependencies).");
