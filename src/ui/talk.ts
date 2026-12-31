import { Issue } from "../core/intent"
import type { API, Plan, Snapshot, TalkEvent, TalkReview } from "../core/types"
import { bind, dialog, el, q, text } from "./dom"
import { icon } from "./icons"

type View={
  t(key:string):string
  source():Snapshot|undefined
  shortcut():string
  refresh():void
  prepare():void
  active(on:boolean):void
  aim(frame?:Snapshot,plan?:Plan):void
  result(review:TalkReview|null,error?:Issue):void
  stop():void
}

// The main process binds the microphone and its action queue to one target.
// The panel only renders progress and accepts manual takeover or cancellation.
export function setupTalk(api:API,view:View) {
  const {t}=view
  let key="",timer=0,armed="",ready=false
  const fields="#history,#clear,#settings,#language,#site,#existing,#source,#live,#annotate,#labels,#refresh,#inspect,#modes,#mic,#stage"
  function mark(on:boolean) {
    for (const item of document.querySelectorAll<HTMLElement>(fields)) item.inert=on
    document.body.classList.toggle("talking",on)
    el("talk").setAttribute("aria-pressed",String(on))
    el("talk").setAttribute("aria-label",t(on?"endVoice":"talkHint"))
    el("talk").title=t(on?"endVoice":"talkHint")
    q("#talk span").textContent=t(on?"endVoice":"talk")
    el("heard").hidden=el("voiceBar").hidden=!on
    ready=false
    el("voiceLog").replaceChildren()
    text("livePhrase","")
    text("spokenTarget","")
    text("endVoice",t(on?"stopKey":"endVoice"))
    view.active(on)
  }
  function end() {
    if (!key) return
    key=""
    clearInterval(timer)
    mark(false)
    view.aim()
  }
  function update(event:TalkEvent) {
    switch(event.kind) {
      case "corrected":
        view.aim()
        el("voiceLog").querySelector(".pending")?.remove()
        text("spokenTarget",t("speakNow"))
        break
      case "ready":
        ready=true
        text("livePhrase",t("talkExample"))
        text("spokenTarget",t("speakNow"))
        break
      case "transcript":
        text("livePhrase",event.text)
        if (!el("voiceLog").querySelector(".pending")) text("spokenTarget",event.text)
        break
      case "reading": {
        const row=document.createElement("div")
        row.className="pending"
        const step=document.createElement("span")
        step.textContent=event.instruction
        row.append(icon("live"),step)
        const list=el("voiceLog")
        if (list.childElementCount>=6) list.firstElementChild!.remove()
        list.append(row)
        row.scrollIntoView({block:"nearest"})
        text("spokenTarget",t("talkChecking")+" · "+event.instruction)
        break
      }
      case "aim":
        view.aim(event.frame,event.plan)
        text("spokenTarget",t("talkNext")+" · "+event.instruction)
        break
      case "done": {
        view.aim()
        const row=el("voiceLog").lastElementChild
        row?.classList.remove("pending")
        row?.firstElementChild?.replaceWith(icon("check"))
        text("spokenTarget",t("talkDone")+" · "+event.instruction)
        break
      }
    }
  }
  api.onTalk((id,event)=>{ if (key && id===key) update(event) })
  bind("talk",()=>{
    if (key) return view.stop()
    const frame=view.source()
    if (!frame) return view.refresh()
    view.prepare()
    armed=frame.token
    q("#talkSource strong").textContent=frame.target.name
    text("talkStopHint",t("talkStop")+" "+view.shortcut())
    dialog("talkStart").showModal()
  })
  bind("startTalk",async()=>{
    dialog("talkStart").close()
    if (key || !armed || view.source()?.token!==armed) return
    const id=key=crypto.randomUUID()
    mark(true)
    text("voiceStatus",t("talkStarting"))
    const until=Date.now()+90000
    timer=window.setInterval(()=>{
      if (Date.now()>=until || document.hidden) return view.stop()
      if (ready) text("voiceStatus",t("voiceOn")+" · "+Math.ceil((until-Date.now())/1000)+"s")
    },300)
    const result=await api.talk(armed,id)
    if (id!==key) return
    end()
    if (result.ok) view.result(result.value)
    else view.result(null,new Issue(result.error))
  })
  return {
    get active(){return !!key},
    isFrame:(id:string)=>!!key && id===key,
    end
  }
}
