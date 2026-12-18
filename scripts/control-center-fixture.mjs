// This fixture may only be used with wrangler --local.
import {createHash} from "node:crypto";
import {writeFileSync} from "node:fs";
const token=createHash("sha256").update("control-center-local-fixture").digest("base64url");
const sql=["CREATE TABLE IF NOT EXISTS account_roles (user_id TEXT NOT NULL,role TEXT NOT NULL,assigned_by TEXT,created_at INTEGER NOT NULL,PRIMARY KEY(user_id,role))"];
for(let i=0;i<43;i++)sql.push("INSERT OR REPLACE INTO users (id,email,password_hash,password_salt,password_iterations,display_name,faction,created_at,updated_at) VALUES ('cc-"+i+"','cc-"+i+"@example.invalid','local-fixture','local-fixture',100000,'Fixture Brawler "+i+"','Pyrus',1000,1000)");
sql.push("INSERT OR REPLACE INTO account_roles (user_id,role,created_at) VALUES ('cc-0','administrator',1000)","INSERT OR REPLACE INTO sessions (token_hash,user_id,created_at,expires_at) VALUES ('"+token+"','cc-0',1000,4102444800000)");
sql.push("INSERT OR REPLACE INTO feedback_reports (id,user_id,kind,message,status,submitted_at,updated_at) VALUES ('f1000000-0000-4000-8000-000000000001',NULL,'bug','Control Center fixture report','pending',1000,1000)");
// Two independent authenticated accounts for invitation delivery regression.
for(const id of ["cc-41","cc-42"]){
  const session=createHash("sha256").update("invitation-local-"+id).digest("base64url");
  sql.push("INSERT OR REPLACE INTO sessions (token_hash,user_id,created_at,expires_at) VALUES ('"+session+"','"+id+"',1000,4102444800000)");
}
// A hidden account remains an eligible participant, but must not be discoverable.
sql.push("INSERT OR REPLACE INTO social_hidden_accounts(user_id,updated_at) VALUES ('cc-41',1000)");
writeFileSync(process.argv[2]||"/tmp/control-center-fixture.sql",sql.join(";\n")+";\n");

