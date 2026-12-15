import type {TestAiDecision,TestAiInspection,TestSeat} from "./ai";
import type {TestAssertion,TestAssertionResult} from "./assertions";
import type {SimulationOptions,SimulationRun} from "./simulation-model";
import type {ReplayTestCheckpoint} from "./replay-checkpoint";
import type {TestRejection} from "./diagnostics";
import type {TestRecipe} from "./session";
import type {TestOpening} from "./opening";
import type {TestHistory} from "./history";
import type {TestIntent,TestRuntimeView} from "./timeline";
export type TestQuery={kind:"ai";actor:TestSeat}|{kind:"ai-next";seats:TestSeat[]}|{kind:"assertions";assertions:TestAssertion[]};
export type TestAnalysis={kind:"ai";inspection:TestAiInspection}|{kind:"ai-next";decision:TestAiDecision|null}|{kind:"assertions";results:TestAssertionResult[]};
export type TestWorkerRequest=
 |{type:"open";requestId:string;recipe:TestRecipe;history?:TestHistory;expectedFingerprint?:string;checkpoint?:ReplayTestCheckpoint}
 |{type:"operate";requestId:string;expectedRevision:number;intent:TestIntent}
 |{type:"analyze";requestId:string;expectedRevision:number;query:TestQuery}
 |{type:"simulate";requestId:string;recipe:TestRecipe;options:SimulationOptions;checkpoint?:ReplayTestCheckpoint};
export type TestWorkerResponse=
 |{type:"opened";requestId:string;opening:TestOpening;view:TestRuntimeView}
 |{type:"updated";requestId:string;view:TestRuntimeView}
 |{type:"analysis";requestId:string;result:TestAnalysis}
 |{type:"progress";requestId:string;run:number;commands:number;result?:SimulationRun}
 |{type:"simulated";requestId:string}
 |{type:"error";requestId:string;message:string;rejection?:TestRejection};
