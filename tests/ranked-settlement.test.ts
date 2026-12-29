import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { rankedLeaderboard, settleRankedSeries } from "../lib/ranked-server";

class D1StatementStub {
  constructor(private database: DatabaseSync, private sql: string, private values: unknown[] = []) {}
  bind(...values: unknown[]) { return new D1StatementStub(this.database, this.sql, values); }
  run() {
    const result = this.database.prepare(this.sql).run(...this.values as []);
    return Promise.resolve({ success: true, meta: { changes: Number(result.changes) } });
  }
  first<T>() { return Promise.resolve((this.database.prepare(this.sql).get(...this.values as []) as T | undefined) ?? null); }
  all<T>() { return Promise.resolve({ success: true, results: this.database.prepare(this.sql).all(...this.values as []) as T[] }); }
}

class D1DatabaseStub {
  readonly sqlite = new DatabaseSync(":memory:");
  prepare(sql: string) { return new D1StatementStub(this.sqlite, sql); }
  async batch(statements: D1StatementStub[]) {
    this.sqlite.exec("BEGIN IMMEDIATE");
    try {
      const results = [];
      for (const statement of statements) results.push(await statement.run());
      this.sqlite.exec("COMMIT");
      return results;
    } catch (error) {
      this.sqlite.exec("ROLLBACK");
      throw error;
    }
  }
}

test("Ranked settlement is idempotent and preserves total BP", async () => {
  const database = new D1DatabaseStub();
  database.sqlite.exec("CREATE TABLE users (id TEXT PRIMARY KEY NOT NULL); INSERT INTO users (id) VALUES ('account-one'), ('account-two');");
  const input = {
    seriesId: "series-1",
    rulesetVersion: 3,
    playerOneUserId: "account-one",
    playerTwoUserId: "account-two",
    winnerUserId: "account-one",
    loserUserId: "account-two",
    score: "2–1",
  };
  const first = await settleRankedSeries(database as never, input);
  const duplicate = await settleRankedSeries(database as never, input);
  assert.deepEqual(duplicate, first);
  assert.equal(first.transfer, 12);

  const ratings = database.sqlite.prepare("SELECT user_id, bp, wins, losses FROM ranked_ratings ORDER BY user_id").all() as Array<{ user_id: string; bp: number; wins: number; losses: number }>;
  assert.equal(ratings.reduce((sum, rating) => sum + rating.bp, 0), 2_000);
  assert.deepEqual(ratings.map((rating) => ({ ...rating })), [
    { user_id: "account-one", bp: 1_012, wins: 1, losses: 0 },
    { user_id: "account-two", bp: 988, wins: 0, losses: 1 },
  ]);
  assert.equal(database.sqlite.prepare("SELECT COUNT(*) AS count FROM ranked_rating_events").get()?.count, 1);
});

 test("leaderboard keeps public positions through filtering, resolves ties and excludes banned and hidden accounts", async () => {
  const database = new D1DatabaseStub();
  database.sqlite.exec(`CREATE TABLE users (id TEXT PRIMARY KEY, display_name TEXT, faction TEXT);
    CREATE TABLE account_bans (user_id TEXT PRIMARY KEY);
    CREATE TABLE social_hidden_accounts (user_id TEXT PRIMARY KEY, updated_at INTEGER NOT NULL);
    CREATE TABLE ranked_ratings (user_id TEXT PRIMARY KEY, bp INTEGER, wins INTEGER, losses INTEGER, last_achieved_at INTEGER, updated_at INTEGER);
    INSERT INTO users VALUES ('a','Alpha','Pyrus'),('b','Beta','Aquos'),('c','Gamma','Darkus'),('d','Banned','Haos'),('e','HiddenChampion','Ventus');
    INSERT INTO ranked_ratings VALUES ('a',1200,5,2,100,100),('b',1200,5,2,100,100),('c',1100,2,2,100,100),('d',1600,10,0,100,100),('e',1500,8,1,100,100);
    INSERT INTO account_bans VALUES ('d');
    INSERT INTO social_hidden_accounts VALUES ('e',100);`);
  const result = await rankedLeaderboard(database as never,{page:1,pageSize:25,search:"Beta",viewer:{id:"b"} as never});
  assert.equal(result.total,1);
  assert.equal(result.entries[0].position,2);
  assert.equal(result.viewerPosition,2);
  assert.equal(result.viewer?.rank,"Gold");
  const global = await rankedLeaderboard(database as never,{page:9,pageSize:25,search:"",viewer:{id:"d"} as never});
  assert.equal(global.page,1);
  assert.deepEqual(global.entries.map(e=>e.userId),["a","b","c"]);
  assert.equal(global.total,3);
  assert.deepEqual(global.entries.map(e=>e.position),[1,2,3]);
  assert.equal(global.viewerPosition,null);
  assert.equal(global.viewerHidden,false);
  assert.equal((await rankedLeaderboard(database as never,{page:1,pageSize:25,search:"%"})).total,0);
  const hidden = await rankedLeaderboard(database as never,{page:1,pageSize:25,search:"HiddenChampion",viewer:{id:"e"} as never});
  assert.deepEqual(hidden.entries,[]);
  assert.equal(hidden.total,0);
  assert.equal(hidden.viewer,null);
  assert.equal(hidden.viewerPosition,null);
  assert.equal(hidden.viewerHidden,true);
  assert.equal(database.sqlite.prepare("SELECT bp FROM ranked_ratings WHERE user_id = ?").get("e")?.bp,1500);
  database.sqlite.exec("DELETE FROM social_hidden_accounts WHERE user_id = 'e'");
  const restored = await rankedLeaderboard(database as never,{page:1,pageSize:25,search:"",viewer:{id:"e"} as never});
  assert.equal(restored.total,4);
  assert.deepEqual(restored.entries.map(e=>e.userId),["e","a","b","c"]);
  assert.equal(restored.viewerPosition,1);
  assert.equal(restored.viewerHidden,false);
 });
