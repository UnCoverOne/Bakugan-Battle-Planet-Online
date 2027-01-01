import { importCardBatch, listImportedCards, importedCardBase } from "../../../lib/card-import-server";
import { auditStatement, ensureAuditSchema } from "../../../lib/admin-audit-server";
import {
  ACCOUNT_ROLES,
  ensureAdministrationSchema,
  getBootstrapAdministratorUserId,
  getDatabase,
  requireAdministrator,
  type AccountDatabase,
  type AccountRole,
} from "../../../lib/account-server";
import {
  deleteAccountData,
  resetAccountData,
} from "../../../lib/account-data-server";
import {
  addAiDeck,
  listDefaultDecks,
  mutateDefaultDeck,
  applyDatabaseCardOverrides,
  deleteAiDeck,
  deletePublicDeck,
  getAdministratorAiVisibility,
  getCardEditorRecord,
  listBakuganRollingSettings,
  listAiDecks,
  listManagedPublicDecks,
  resetBakuganRollingOverride,
  resetCardOverride,
  saveBakuganRollingOverride,
  saveCardOverride,
  setAdministratorAiVisibility,
  setAiDeckEnabled,
  updateAiDeck,
  updatePublicDeck,
} from "../../../lib/administration-server";
import { loadAdministratorMatchEngineHistory } from "../../../lib/admin-engine-history-server";
import { CARDS } from "../../../lib/data";
import { loadStagedCardRevisions, listCardPublicationRevisions, storeCardPublicationRevision, loadCardPublicationRevision, activeCardPublicationRevision, publishCardRevision } from "../../../lib/card-publication-server";
import { prepareCardPublication, reviewedPublicationDefinition } from "../../../lib/content/card-publication";
import type { CardDraft } from "../../../lib/content/card-authoring";
import type { AuthoredRules } from "../../../lib/content/rule-authoring-schema";
import {
  getRankedRulesAdministration,
  publishRankedRules,
  rollbackRankedRules,
  saveRankedRulesDraft,
} from "../../../lib/ranked-server";
import { assertSameOrigin, enforceD1RateLimit, requestClientKey } from "../../../lib/request-security";
import {
  AuthorizationError,
  ConflictError,
  ValidationError,
  serverErrorResponse,
} from "../../../lib/server-errors";

export const dynamic = "force-dynamic";
const MAX_ADMIN_BYTES = 1_000_000;

function rankedDeckSizeInput(value: unknown) {
  if (value == null) return undefined;
  const deckSize = Number(value);
  if (!Number.isInteger(deckSize) || deckSize < 1 || deckSize > 200) {
    throw new ValidationError("Competitive deck size must be a whole number between 1 and 200.");
  }
  return deckSize;
}
const json = (value: unknown, status = 200) => Response.json(value, {
  status,
  headers: { "cache-control": "no-store" },
});

async function listUsers(db: AccountDatabase, params: URLSearchParams) {
  const bootstrap=await getBootstrapAdministratorUserId();
  const filters:string[]=[], values:(string|number)[]=[];
  const id=params.get("id"), query=params.get("q")?.trim().toLowerCase().slice(0,200);
  if(id){filters.push("users.id=?");values.push(id);}
  if(query){filters.push("(instr(lower(users.display_name),?)>0 OR instr(lower(users.email),?)>0 OR instr(lower(users.id),?)>0)");values.push(query,query,query);}
  const role=params.get("role");
  if(role==="player"){filters.push("NOT EXISTS (SELECT 1 FROM account_roles ar WHERE ar.user_id=users.id) AND users.id<>?");values.push(bootstrap??"");}
  else if(role==="administrator"){filters.push("(EXISTS (SELECT 1 FROM account_roles ar WHERE ar.user_id=users.id AND ar.role='administrator') OR users.id=?)");values.push(bootstrap??"");}
  else if(role==="moderator"){filters.push("EXISTS (SELECT 1 FROM account_roles ar WHERE ar.user_id=users.id AND ar.role='moderator')");}
  const status=params.get("status"),visibility=params.get("visibility");
  if(status==="Banned"||status==="Active")filters.push("account_bans.user_id IS "+(status==="Banned"?"NOT NULL":"NULL"));
  if(visibility==="Hidden"||visibility==="Visible")filters.push("social_hidden_accounts.user_id IS "+(visibility==="Hidden"?"NOT NULL":"NULL"));
  const from=" FROM users LEFT JOIN account_bans ON account_bans.user_id=users.id LEFT JOIN social_hidden_accounts ON social_hidden_accounts.user_id=users.id";
  const where=filters.length?" WHERE "+filters.join(" AND "):"";
  const sort=params.get("sort"),order=sort==="Name"?"users.display_name COLLATE NOCASE ASC":sort==="Name Z–A"?"users.display_name COLLATE NOCASE DESC":sort==="Oldest"?"users.created_at ASC":"users.created_at DESC";
  const pageSize=40;
  const count=await db.prepare("SELECT COUNT(*) AS count"+from+where).bind(...values).first<{count:number}>();
  const total=Number(count?.count??0);
  const page=Math.min(Math.max(1,Math.ceil(total/pageSize)),Math.max(1,Math.floor(Number(params.get("page"))||1)));
  const records=await db.prepare("SELECT users.id, users.email, users.display_name, users.faction, users.created_at, users.updated_at, account_bans.reason AS ban_reason, account_bans.banned_at, CASE WHEN social_hidden_accounts.user_id IS NULL THEN 0 ELSE 1 END AS social_hidden, (SELECT group_concat(ar.role, ',') FROM account_roles ar WHERE ar.user_id=users.id) AS roles"+from+where+" ORDER BY "+order+", users.id ASC LIMIT ? OFFSET ?").bind(...values,pageSize,(page-1)*pageSize).all();
  return {users:(records.results??[]).map(row=>{
    const roles=String(row.roles??"").split(",").filter(Boolean);
    const protectedAccount=Boolean(bootstrap&&row.id===bootstrap);
    if(protectedAccount&&!roles.includes("administrator"))roles.unshift("administrator");
    return {id:row.id,email:row.email,displayName:row.display_name,faction:row.faction,createdAt:row.created_at,updatedAt:row.updated_at,roles,protected:protectedAccount,banned:row.banned_at!=null,socialHidden:Boolean(row.social_hidden),banReason:row.ban_reason??""};
  }),total,page,pageSize,roles:ACCOUNT_ROLES};
}

async function userById(db: AccountDatabase, userId: string) {
  return db.prepare("SELECT id, email, display_name, faction FROM users WHERE id = ?")
    .bind(userId).first<{ id: string; email: string; display_name: string; faction: string }>();
}

async function assertMutableUser(db: AccountDatabase, userId: string) {
  const target = await userById(db, userId);
  if (!target) throw new ConflictError("The selected account no longer exists.");
  const bootstrapAdministratorId = await getBootstrapAdministratorUserId();
  if (bootstrapAdministratorId && target.id === bootstrapAdministratorId) {
    throw new AuthorizationError("The bootstrap administrator account is protected.");
  }
  return target;
}

export async function GET(request: Request) {
  const correlationId = request.headers.get("x-correlation-id") ?? crypto.randomUUID();
  try {
    const administrator = await requireAdministrator(request);
    const db = await getDatabase();
    await ensureAdministrationSchema(db);
    const url = new URL(request.url);
    const section = url.searchParams.get("section") ?? "users";
    const id = url.searchParams.get("id");
    const code = url.searchParams.get("code");
    if (section === "users") return json({ ...(await listUsers(db,url.searchParams)), correlationId });
    if (section === "testing-catalogue") {
      const [imports,staged]=await Promise.all([listImportedCards(db),loadStagedCardRevisions(db)]);
      return json({imports:imports.filter(entry=>entry.status!=="live"),staged,correlationId});
    }
    if (section === "card-imports") return json({imports:await listImportedCards(db),correlationId});
    if (section === "card-editor") {
      if(!id)throw new ValidationError("Select a card printing.");
      return json({...(await getCardEditorRecord(db,id)),correlationId});
    }
    if (section === "cards") {
      await applyDatabaseCardOverrides(db);
      return json({ cards: CARDS, rollingSettings: listBakuganRollingSettings(), correlationId });
    }
    if (section === "ai-visibility") {
      return json({ ...(await getAdministratorAiVisibility(db, administrator.id)), correlationId });
    }
    if (section === "match-engine-history") {
      if (!code || !/^[A-Z2-9]{6}$/i.test(code)) throw new ValidationError("A valid match code is required.");
      const history = await loadAdministratorMatchEngineHistory(db, code.toUpperCase(), administrator.id);
      if (!history) throw new ConflictError("The selected match is no longer available.");
      return json({ history, correlationId });
    }
    if(section==="default-decks"){
      const decks=await listDefaultDecks(db);
      return json({decks:id?decks.filter(item=>item.id===id):decks,correlationId});
    }
    if (section === "ai-decks") {
      const decks = await listAiDecks(db);
      return json({ decks: id ? decks.filter((item) => item.id === id) : decks, correlationId });
    }
    if (section === "public-decks") {
      const decks = await listManagedPublicDecks(db);
      return json({ decks: id ? decks.filter((item) => item.deck.id === id) : decks, correlationId });
    }
    if (section === "ranked") return json({ ...(await getRankedRulesAdministration(db)), correlationId });
    throw new ValidationError("Unknown administration section.");
  } catch (error) {
    return serverErrorResponse(error, correlationId, "Administrator data is unavailable.", { route: "/api/admin", method: "GET" });
  }
}

export async function POST(request: Request) {
  const correlationId = request.headers.get("x-correlation-id") ?? crypto.randomUUID();
  try {
    assertSameOrigin(request);
    const administrator = await requireAdministrator(request);
    const db = await getDatabase();
    await ensureAdministrationSchema(db);
    await enforceD1RateLimit(db, `admin:${administrator.id}:${requestClientKey(request)}`, 120, 60_000);
    const raw = await request.text();
    if (new TextEncoder().encode(raw).byteLength > MAX_ADMIN_BYTES) {
      return json({ error: "Administrator request is too large.", code: "VALIDATION_ERROR", correlationId }, 413);
    }
    let body: Record<string, unknown>;
    try {
      body = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      throw new ValidationError("Administrator request is not valid JSON.");
    }
    const action = String(body.action ?? "");
    if(action==="card-import")return json({results:await importCardBatch(db,body.cards,administrator.id),correlationId},201);
    const accountAudit = async (target: {id:string;display_name:string}, label:string, before:Record<string,unknown>|null, after:Record<string,unknown>|null, reason?:string) => {
      await ensureAuditSchema(db);
      return auditStatement(db,{actorId:administrator.id,category:"Brawlers",action:label,resourceId:target.id,resourceName:target.display_name,before,after,reason});
    };

    if (action === "set-social-hidden") {
      const userId = String(body.userId ?? "");
      if (typeof body.hidden !== "boolean") throw new ValidationError("Social visibility must be true or false.");
      const target = await assertMutableUser(db, userId);
      const before=Boolean(await db.prepare("SELECT user_id FROM social_hidden_accounts WHERE user_id=?").bind(userId).first());
      if(before!==body.hidden) await db.batch([
        body.hidden ? db.prepare("INSERT INTO social_hidden_accounts (user_id, updated_at) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET updated_at = excluded.updated_at").bind(userId,Date.now()) : db.prepare("DELETE FROM social_hidden_accounts WHERE user_id=?").bind(userId),
        await accountAudit(target,"Changed social visibility",{hidden:before},{hidden:body.hidden}),
      ]);
      return json({ ok: true, correlationId });
    }

    if (action === "set-role") {
      const userId = String(body.userId ?? "");
      const role = String(body.role ?? "") as AccountRole;
      if (!ACCOUNT_ROLES.includes(role)) throw new ValidationError("Role is invalid.");
      const target=await assertMutableUser(db,userId);
      if(userId===administrator.id&&role==="administrator"&&body.enabled===false)throw new AuthorizationError("You cannot revoke your own administrator role.");
      if(typeof body.enabled!=="boolean") throw new ValidationError("Role availability must be true or false.");
      const before=Boolean(await db.prepare("SELECT role FROM account_roles WHERE user_id=? AND role=?").bind(userId,role).first());
      if(before!==body.enabled) await db.batch([
        body.enabled ? db.prepare("INSERT OR IGNORE INTO account_roles (user_id, role, assigned_by, created_at) VALUES (?, ?, ?, ?)").bind(userId,role,administrator.id,Date.now()) : db.prepare("DELETE FROM account_roles WHERE user_id=? AND role=?").bind(userId,role),
        await accountAudit(target,"Changed account role",{role,enabled:before},{role,enabled:body.enabled}),
      ]);
      return json({ ok: true, correlationId });
    }

    if (action === "reset-user-data") {
      const userId = String(body.userId ?? "");
      // Account-data resets do not change administrator roles or account access.
      const target = await userById(db, userId);
      if (!target) throw new ConflictError("The selected account no longer exists.");
      const bootstrapAdministratorId = await getBootstrapAdministratorUserId();
      if (bootstrapAdministratorId === userId && administrator.id !== userId) {
        throw new AuthorizationError("Only the bootstrap administrator can reset its own data.");
      }
      const scope = String(body.scope ?? "");
      if (!["all", "decks", "history", "settings", "profile", "achievements"].includes(scope)) {
        throw new ValidationError("Choose a supported account-data type.");
      }
      const event=await accountAudit(target,"Reset account data",null,{scope});
      await resetAccountData(
        db,
        userId,
        scope as "all" | "decks" | "history" | "settings" | "profile" | "achievements",
        { displayName: target.display_name, faction: target.faction },
        [event],
      );
      return json({ ok: true, correlationId });
    }

    if (action === "ban-user") {
      const userId = String(body.userId ?? "");
      const target=await assertMutableUser(db,userId);
      if(userId===administrator.id)throw new AuthorizationError("You cannot ban your own account.");
      const reason = String(body.reason ?? "").trim().slice(0, 500);
      if(!reason) throw new ValidationError("A ban reason is required.");
      const before=await db.prepare("SELECT reason FROM account_bans WHERE user_id=?").bind(userId).first<{reason:string}>();
      await db.batch([
        db.prepare("INSERT INTO account_bans (user_id, reason, banned_by, banned_at) VALUES (?, ?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET reason=excluded.reason,banned_by=excluded.banned_by,banned_at=excluded.banned_at").bind(userId,reason,administrator.id,Date.now()),
        db.prepare("DELETE FROM sessions WHERE user_id=?").bind(userId),
        await accountAudit(target,"Banned account",{banned:Boolean(before),reason:before?.reason??""},{banned:true},reason),
      ]);
      return json({ ok: true, correlationId });
    }

    if (action === "unban-user") {
      const userId = String(body.userId ?? "");
      const target=await assertMutableUser(db,userId);
      const prior=await db.prepare("SELECT reason FROM account_bans WHERE user_id=?").bind(userId).first<{reason:string}>();
      if(prior) await db.batch([db.prepare("DELETE FROM account_bans WHERE user_id=?").bind(userId),await accountAudit(target,"Unbanned account",{banned:true,reason:prior.reason},{banned:false})]);
      return json({ ok: true, correlationId });
    }

    if (action === "delete-user") {
      const userId = String(body.userId ?? "");
      const target=await assertMutableUser(db,userId);
      if(userId===administrator.id)throw new AuthorizationError("You cannot delete your own account.");
      const event=await accountAudit(target,"Deleted account",{exists:true},{exists:false});
      await deleteAccountData(db, userId, [
        db.prepare("DELETE FROM sessions WHERE user_id = ?").bind(userId),
        db.prepare("DELETE FROM account_roles WHERE user_id = ?").bind(userId),
        db.prepare("DELETE FROM account_bans WHERE user_id = ?").bind(userId),
        event,
        db.prepare("DELETE FROM users WHERE id = ?").bind(userId),
      ]);
      return json({ ok: true, correlationId });
    }

    if (action === "bakugan-roll-save") {
      return json({ rolling: await saveBakuganRollingOverride(db, body.rolling, administrator.id), correlationId });
    }
    if (action === "bakugan-roll-reset") {
      await resetBakuganRollingOverride(db, String(body.catalogId ?? ""), administrator.id);
      return json({ ok: true, correlationId });
    }
    // Publication requires explicit review and a compare-and-swap on both revision pointers.
    if (action === "card-publication-read") {
      const catalogId = String(body.catalogId ?? "");
      const revision = body.revision;
      if (!CARDS.some(card => card.id === catalogId) && !await importedCardBase(db,catalogId)) throw new ValidationError("Unknown printing.");
      if (typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 1) {
        throw new ValidationError("A valid revision is required.");
      }
      return json({ snapshot: await loadCardPublicationRevision(db, catalogId, revision), published: (await activeCardPublicationRevision(db,catalogId))===revision, correlationId });
    }
    if (action === "card-publication-history") {
      const catalogId = String(body.catalogId ?? "");
      if (!CARDS.some(card => card.id === catalogId) && !await importedCardBase(db,catalogId)) throw new ValidationError("Unknown printing.");
      return json({ revisions: await listCardPublicationRevisions(db, catalogId), activeRevision: await activeCardPublicationRevision(db,catalogId), correlationId });
    }
    if (action === "card-publication-preview" || action === "card-publication-stage" || action === "card-publication-publish") {
      const catalogId = String(body.catalogId ?? "");
      if (!body.draft || typeof body.draft !== "object" || Array.isArray(body.draft)
        || !body.rules || typeof body.rules !== "object" || Array.isArray(body.rules)) {
        throw new ValidationError("A card draft and authored rules are required.");
      }
      let candidate: ReturnType<typeof prepareCardPublication>;
      try {
        const importedBase=await importedCardBase(db,catalogId);
        candidate = prepareCardPublication(catalogId, body.draft as CardDraft, body.rules as AuthoredRules, importedBase, importedBase?(await listImportedCards(db)).map(entry=>entry.card):[],Boolean(importedBase&&await activeCardPublicationRevision(db,catalogId)===0));
      } catch (error) {
        throw new ValidationError(error instanceof Error ? error.message : "Invalid card revision.");
      }
      if (action === "card-publication-publish") {
        const expectedRevision=body.expectedRevision, expectedHead=body.expectedHead;
        if(typeof expectedRevision!=="number"||typeof expectedHead!=="number"||body.confirmedReview!==true)throw new ValidationError("Explicit review and revision checks are required.");
        if(body.fingerprint!==candidate.fingerprint)throw new ConflictError("The candidate has changed. Preview it again.");
        if(candidate.card.type==="Evo"&&!CARDS.some(card=>card.catalogId===catalogId)){
          await applyDatabaseCardOverrides(db);
          if(candidate.definition.play.evolvesFrom.some(id=>!CARDS.some(card=>card.catalogId===id&&card.type==="Character")))throw new ValidationError("All Evolution targets must be live Character cards.");
        }
        try{reviewedPublicationDefinition(candidate.definition);}catch(error){throw new ValidationError(error instanceof Error?error.message:"Invalid publication provenance.");}
        return json({...await publishCardRevision(db,catalogId,candidate,expectedRevision,expectedHead,administrator.id),correlationId},201);
      }
      if (action === "card-publication-stage") {
        const expectedRevision = body.expectedRevision;
        if (typeof expectedRevision !== "number" || !Number.isSafeInteger(expectedRevision) || expectedRevision < 0) {
          throw new ValidationError("A valid expected revision is required.");
        }
        if (body.fingerprint !== candidate.fingerprint) throw new ConflictError("The candidate has changed. Preview it again.");
        const revision = await storeCardPublicationRevision(db, catalogId, candidate, expectedRevision, administrator.id);
        return json({ ...revision, published: false, correlationId }, 201);
      }
      return json({ candidate, published: false, correlationId });
    }
    if (action === "card-save") return json({ card: await saveCardOverride(db, body.card, administrator.id), correlationId });
    if (action === "card-reset") {
      await resetCardOverride(db, String(body.catalogId ?? ""), administrator.id);
      return json({ ok: true, correlationId });
    }
    if (action === "ai-visibility") {
      return json({
        ...(await setAdministratorAiVisibility(db, administrator.id, Boolean(body.enabled))),
        correlationId,
      });
    }
    if(["default-add","default-update","default-toggle","default-delete"].includes(action)){
      if(action==="default-toggle"&&typeof body.enabled!=="boolean")throw new ValidationError("Availability must be true or false.");
      const deck=await mutateDefaultDeck(db,action.slice(8) as "add"|"update"|"toggle"|"delete",String(body.id??""),body.deck,body.enabled!==false,administrator.id);
      return json({deck,correlationId},action==="default-add"?201:200);
    }
    if (action === "ai-add") return json({ deck: await addAiDeck(db, body.deck, administrator.id,body.enabled!==false), correlationId }, 201);
    if (action === "ai-update") return json({ deck: await updateAiDeck(db, String(body.id ?? ""), body.deck, administrator.id), correlationId });
    if (action === "ai-toggle") {
      await setAiDeckEnabled(db, String(body.id ?? ""), Boolean(body.enabled), administrator.id);
      return json({ ok: true, correlationId });
    }
    if (action === "ai-delete") {
      await deleteAiDeck(db, String(body.id ?? ""), administrator.id);
      return json({ ok: true, correlationId });
    }
    if (action === "public-update") return json({ deck: await updatePublicDeck(db, String(body.id ?? ""), body.deck, administrator.id), correlationId });
    if (action === "public-delete") {
      await deletePublicDeck(db, String(body.id ?? ""), administrator.id);
      return json({ ok: true, correlationId });
    }
    if (action === "ranked-save-draft") {
      return json({ draft: await saveRankedRulesDraft(db, body.restrictions, rankedDeckSizeInput(body.deckSize), administrator.id, {meta: body.meta, enabledSets: body.enabledSets, copyLimit: body.copyLimit, expectedVersion: body.expectedVersion, expectedDraftUpdatedAt: body.expectedDraftUpdatedAt}), correlationId });
    }
    if (action === "ranked-publish") {
      return json({ ruleset: await publishRankedRules(db, body.restrictions, rankedDeckSizeInput(body.deckSize), administrator.id, {meta: body.meta, enabledSets: body.enabledSets, copyLimit: body.copyLimit, expectedVersion: body.expectedVersion, expectedDraftUpdatedAt: body.expectedDraftUpdatedAt}), correlationId });
    }
    if (action === "ranked-rollback") {
      const version = Number(body.version);
      if (!Number.isInteger(version) || version < 1) throw new ValidationError("Choose a valid Ranked ruleset version.");
      return json({ ruleset: await rollbackRankedRules(db, version, administrator.id), correlationId });
    }
    throw new ValidationError("Unknown administrator action.");
  } catch (error) {
    return serverErrorResponse(error, correlationId, "Administrator action failed.", { route: "/api/admin", method: "POST" });
  }
}
