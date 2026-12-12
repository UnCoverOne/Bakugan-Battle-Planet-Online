import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";

const migration = readFileSync("migrations/0028_account_snapshot_cutover.sql","utf8");
function fixture() {
  const db = new DatabaseSync(":memory:");
  db.exec(`
    CREATE TABLE users(id TEXT PRIMARY KEY);
    INSERT INTO users VALUES ('one'),('two');
    CREATE TABLE user_data(user_id TEXT PRIMARY KEY, data_json TEXT, updated_at INTEGER);
    CREATE TABLE user_match_history_reset_ids(user_id TEXT,event_id TEXT,reset_at INTEGER,PRIMARY KEY(user_id,event_id));
    INSERT INTO user_match_history_reset_ids VALUES('one','deleted',1);
  `);
  for (const name of ["0004_account_entities","0008_collection_entity"]) {
    db.exec(readFileSync("migrations/"+name+".sql","utf8"));
  }
  return db;
}
test("account cutover preserves current entities, history resets, draft, collection and deletion markers",()=>{
  const db=fixture();
  const data=JSON.stringify({
    profile:{signedIn:true},settings:{gameSoundVolume:34},collection:{x:1},builderDeck:{id:"draft"},
    decks:[{id:"a"}],deletedDecks:[{id:"b",deletedAt:"2026-01-01"}],
    history:[{id:"saved",at:"2026-01-02"},{id:"deleted",at:"2026-01-01"}],
    online:true,match:{id:"private"},completedTrainingMatchIds:["done"]
  });
  db.prepare("INSERT INTO user_data VALUES(?,?,1), (?,?,2)").run("one",data,"two",data);
  db.exec("INSERT INTO user_data_entities VALUES('two','profile','main',7,'{}',NULL,2)");
  db.exec(migration);
  db.exec(migration);
  const get=(type:string,id="main")=>db.prepare("SELECT * FROM user_data_entities WHERE user_id='one' AND entity_type=? AND entity_id=?").get(type,id)!;
  const read=(type:string,id?:string)=>JSON.parse(String(get(type,id).data_json));
  assert.equal(read("profile").signedIn,false);
  assert.equal(read("settings").gameSoundVolume,34);
  assert.equal(read("draft").id,"draft");
  assert.equal(read("collection").x,1);
  assert.equal(read("deck","a").id,"a");
  assert.equal(get("deck","b").deleted_at,"2026-01-01");
  assert.equal(read("preferences").activeTrainingMatch,null);
  assert.deepEqual(read("preferences").completedTrainingMatchIds,["done"]);
  assert.deepEqual(db.prepare("SELECT event_id FROM user_match_history").all().map(row=>row.event_id),["saved"]);
  assert.deepEqual(db.prepare("SELECT revision FROM user_data_entities WHERE user_id='two'").all().map(row=>row.revision),[7]);
  assert.equal(db.prepare("SELECT count(*) n FROM user_data").get()?.n,2);
  db.close();
});
test("invalid account snapshots stop the cutover before writes",()=>{
  const db=fixture();
  db.exec("INSERT INTO user_data VALUES('one','{}',1)");
  assert.throws(()=>db.exec(migration),/CHECK/);
  assert.equal(db.prepare("SELECT count(*) n FROM user_data_entities").get()?.n,0);
  db.close();
});

test("signup accepts current replay metadata without requiring an embedded event log", async () => {
  const {validateUserSnapshot} = await import("../lib/user-data-server");
  const record = {id:"match",at:"2026-01-02",replayStorage:"local",replayAvailable:true};
  const snapshot = {schemaVersion:1,decks:[],history:[record]};
  assert.doesNotThrow(()=>validateUserSnapshot(snapshot));
  assert.throws(()=>validateUserSnapshot({...snapshot, history:[{...record,log:"invalid"}]}),/event log/);
});
