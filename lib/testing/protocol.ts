import type {ReplayTestCheckpoint} from "./replay-checkpoint";
import type {TestRejection} from "./diagnostics";
import type {TestRecipe} from "./session";
import type {TestOpening} from "./opening";
import type {TestHistory} from "./history";
import type {TestIntent,TestRuntimeView} from "./timeline";
export type TestWorkerRequest=
 |{type:"open";requestId:string;recipe:TestRecipe;history?:TestHistory;expectedFingerprint?:string;checkpoint?:ReplayTestCheckpoint}
 |{type:"operate";requestId:string;expectedRevision:number;intent:TestIntent};
export type TestWorkerResponse=
 |{type:"opened";requestId:string;opening:TestOpening;view:TestRuntimeView}
 |{type:"updated";requestId:string;view:TestRuntimeView}
 |{type:"error";requestId:string;message:string;rejection?:TestRejection};
