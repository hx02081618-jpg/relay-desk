import {startBridge} from './bridge.mjs'

export const inject=['agents','sessions','tools','sessionController','sessionQuery']
let started=false

export function apply(ctx){
 if(started)return
 started=true
 const bridge=startBridge(ctx)
 ctx.effect(()=>()=>bridge.stop(),'aiw.harness.bridge')
}
