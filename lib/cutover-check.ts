import {MATCH_STATE_SCHEMA} from "./session-version";

// These queries are read-only. Pending bindings have no reliable snapshot yet.
export const sessionCutoverQuery = `
SELECT
  (SELECT count(*) FROM lobby_series_bindings b
   LEFT JOIN matches m ON m.code=b.match_code
   WHERE b.status='initializing' OR (b.status='active' AND
     CASE WHEN json_valid(m.state_json) THEN json_extract(m.state_json,'$.matchSchema') IS NOT ${MATCH_STATE_SCHEMA} ELSE 1 END)) AS online,
  (SELECT count(*) FROM lobby_training_series
   WHERE status='active' AND json_extract(state_json,'$.matchSchema') IS NOT ${MATCH_STATE_SCHEMA}) AS training`;

export const accountCutoverQuery = `
SELECT count(*) AS pending FROM user_data s
WHERE NOT EXISTS (SELECT 1 FROM user_data_entities e WHERE e.user_id=s.user_id)`;

export function assertCutoverReady(row:unknown,keys:readonly string[]) {
  if(!row || typeof row!=="object")throw Error("Missing D1 cutover result.");
  for(const key of keys){
    const count=Reflect.get(row,key);
    if(count!==0)throw Error(`Deployment blocked. Review ${key} count (${String(count)}) before publishing. See docs/frontend-clean-slate.md.`);
  }
}
