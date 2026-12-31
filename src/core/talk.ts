import { setTimeout as delay } from "node:timers/promises"
import { Issue } from "./intent"
import { maxSteps, windowCommand } from "./routine"
import { SpokenTurns, voicePermission } from "./speech"
import type { Session } from "./session"
import type { Box, Label, Language, TalkEvent, TalkReview } from "./types"

export type Heard = {ready:true} | {text:string,final:boolean}

type TalkOptions = {
  session:Session
  target:string
  language:Language
  signal:AbortSignal
  listen(signal:AbortSignal,hear:(speech:Heard)=>void):Promise<void>
  watch(signal:AbortSignal,firstFrame:()=>void):Promise<void>
  update(event:TalkEvent):void
  ready():void
  quiet(signal:AbortSignal):Promise<boolean>
  perform(ticket:string,field?:Box):Promise<void>
}

// One audio stream and one video feed share a short, explicitly opened session.
// Only recognized speech enters the queue. No provider or screen text can add steps.
export function talk(options:TalkOptions):Promise<TalkReview|null> {
  const {session,target,language,signal}=options
  signal.throwIfAborted()
  const voice=new AbortController()
  let pending=new AbortController()
  const turns=new SpokenTurns()
  const queue:string[]=[]
  let selected:{field:Label,at:number}|undefined
  let running=false, ready=false, visible=false, speaking=false
  let review:Omit<TalkReview,"rest">|undefined
  return new Promise((resolve,reject)=>{
    const stop=()=>finish()
    const timeout=setTimeout(stop,90000)
    function finish(review:TalkReview|null=null,err?:unknown) {
      if (voice.signal.aborted) return
      clearTimeout(timeout)
      signal.removeEventListener("abort",stop)
      voice.abort()
      pending.abort()
      queue.length=0
      if (!review) session.cancel(true)
      if (err) reject(err)
      else resolve(review)
    }
    function failed(err:unknown) {
      if (err instanceof Issue && err.message==="stopNow") finish()
      else finish(null,err)
    }
    function checkReview() {
      if (review && !speaking) finish({...review,rest:queue.slice()})
    }
    async function step(instruction:string,signal:AbortSignal) {
      options.update({kind:"reading",instruction})
      const frame=await session.capture(target)
      signal.throwIfAborted()
      if (frame.target.id!==target) throw new Issue("refresh")
      const plan=windowCommand(instruction) ? undefined:await session.plan(
        {token:frame.token,instruction,sharing:"local",omit:[]},language,
        async()=>{throw new Issue("invalidPlan")}).catch(err=>{
          if (err instanceof Issue && err.message==="noMatch") return undefined
          throw err
        })
      signal.throwIfAborted()
      if (!plan) {
        review={instruction,frame}
        checkReview()
        return
      }
      const permission=voicePermission(plan,instruction,frame.labels,
        selected && Date.now()-selected.at<12000 ? selected.field:undefined)
      selected=undefined
      if (!permission.run) {
        review={instruction,frame,plan}
        checkReview()
        return
      }
      options.update({kind:"aim",instruction,plan,frame})
      if (!await options.quiet(signal)) throw new Issue("takeover")
      signal.throwIfAborted()
      await options.perform(plan.ticket,permission.selected??permission.field)
      signal.throwIfAborted()
      if (permission.selected) selected={field:permission.selected,at:Date.now()}
      options.update({kind:"done",instruction})
      await delay(220,undefined,{signal})
    }
    async function drain() {
      if (running || !visible || !ready) return
      running=true
      try {
        while (queue.length && !review && !voice.signal.aborted) {
          const signal=pending.signal
          try { await step(queue.shift()!,signal) }
          catch (err) { if (!signal.aborted) failed(err) }
        }
      } finally { running=false }
    }
    function correct() {
      pending.abort()
      session.cancel()
      pending=new AbortController()
      review=undefined
      selected=undefined
      queue.length=0
      options.update({kind:"corrected"})
    }
    // Let the native video stream start before requesting a separate still.
    // A fast recognizer can finish its first clause before the first frame.
    function begin() {
      if (!ready || !visible || voice.signal.aborted) return
      options.ready()
      options.update({kind:"ready"})
      void drain()
    }
    function heard(event:Heard) {
      if (voice.signal.aborted) return
      try {
        if ("ready" in event) {
          if (ready) return
          ready=true
          begin()
          return
        }
        if (!ready) throw new Issue("noVoice")
        const parts=turns.push(event.text,event.final,correct)
        speaking=!event.final
        if (queue.length+parts.length+Number(!!review || running)>maxSteps) throw new Issue("tooMany")
        options.update({kind:"transcript",text:event.text})
        queue.push(...parts)
        checkReview()
        void drain()
      } catch (err) { failed(err) }
    }
    signal.addEventListener("abort",stop,{once:true})
    const lost=()=>finish(null,new Issue("sourceLost"))
    void options.watch(voice.signal,()=>{ if (!visible) { visible=true; begin() } }).then(lost,lost)
    void options.listen(voice.signal,heard).then(()=>finish(),failed)
  })
}
