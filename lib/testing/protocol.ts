import type {TestRecipe} from "./session";
import type {TestOpening} from "./opening";
export type TestWorkerRequest={type:"open";requestId:string;recipe:TestRecipe};
export type TestWorkerResponse={type:"opened";requestId:string;opening:TestOpening}|{type:"error";requestId:string;message:string};
