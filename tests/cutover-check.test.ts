import {DatabaseSync} from "node:sqlite";
import assert from "node:assert/strict";
import test from "node:test";
import {accountCutoverQuery,sessionCutoverQuery,assertCutoverReady} from "../lib/cutover-check";
import {MATCH_STATE_SCHEMA} from "../lib/session-version";

test("deployment stops for unconverted accounts and incompatible live sessions",()=>{
  const db=new DatabaseSync(":memory:");
  try{
    db.exec(`CREATE TABLE user_data(user_id);
      CREATE TABLE user_data_entities(user_id);
      CREATE TABLE matches(code,state_json);
      CREATE TABLE lobby_training_series(status,state_json);
      CREATE TABLE lobby_series_bindings(status,match_code);
      INSERT INTO user_data VALUES('account');
      INSERT INTO matches VALUES('stale','{}'),('valid','{"matchSchema":${MATCH_STATE_SCHEMA}}');
      INSERT INTO lobby_series_bindings VALUES('active','stale'),('active','valid'),('active','missing'),('completed','old');
      INSERT INTO lobby_training_series VALUES('active','{}'),('completed','{}');`);
    const sessions=()=>db.prepare(sessionCutoverQuery).get();
    const accounts=()=>db.prepare(accountCutoverQuery).get();
    assert.deepEqual({...sessions()},{online:2,training:1});
    assert.throws(()=>assertCutoverReady(sessions(),["online","training"]),/online/);
    assert.throws(()=>assertCutoverReady(accounts(),["pending"]),/pending/);
    assert.throws(()=>assertCutoverReady({},["pending"]),/blocked/);
    db.exec("INSERT INTO user_data_entities VALUES('account'); UPDATE lobby_series_bindings SET status='completed' WHERE match_code!='valid'; UPDATE lobby_training_series SET status='completed'");
    assertCutoverReady(sessions(),["online","training"]);
    assertCutoverReady(accounts(),["pending"]);
  }finally{db.close();}
});
