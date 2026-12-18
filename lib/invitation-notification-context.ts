import {AsyncLocalStorage} from "node:async_hooks";
const context=new AsyncLocalStorage<{waitUntil(promise:Promise<unknown>):void}>();
export function withInvitationNotificationContext<T>(execution:{waitUntil(promise:Promise<unknown>):void},run:()=>T):T{return context.run(execution,run);}
export async function scheduleInvitationNotification(task:Promise<unknown>){const execution=context.getStore();if(execution)execution.waitUntil(task);else await task;}
