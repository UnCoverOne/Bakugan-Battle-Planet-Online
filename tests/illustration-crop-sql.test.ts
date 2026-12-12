import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
test("crop settings retain per-printing revision and reject stale edits after reset",()=>{
 const db=new DatabaseSync(":memory:");db.exec(readFileSync("migrations/0027_card_illustration_crops.sql","utf8"));
 const insert=db.prepare("INSERT OR IGNORE INTO card_illustration_crops(printing_id,crop_json,revision,updated_at,updated_by) VALUES(?,?,1,?,?)");
 const update=db.prepare("UPDATE card_illustration_crops SET crop_json=?,revision=revision+1,updated_at=?,updated_by=? WHERE printing_id=? AND revision=?");
 assert.equal(Number(insert.run("bb-1","{}",1,"admin").changes),1);
 assert.equal(Number(insert.run("bb-1","{}",1,"other").changes),0);
 assert.equal(Number(insert.run("bb-2","{}",1,"admin").changes),1);
 assert.equal(Number(update.run(null,2,"admin","bb-1",1).changes),1);
 assert.equal(Number(update.run("{}",3,"other","bb-1",1).changes),0);
 const reset=db.prepare("SELECT crop_json,revision FROM card_illustration_crops WHERE printing_id=?").get("bb-1");
 assert.equal(reset?.crop_json,null);assert.equal(reset?.revision,2);db.close();
});
