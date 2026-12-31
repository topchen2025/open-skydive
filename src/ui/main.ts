import type { API, Intent, Label, Plan, Reply, Settings, Sharing, Snapshot, Target } from "../core/types"
import { Issue, localIntent } from "../core/intent"
import { canAdvance, maxSteps, searchSteps, splitCommands, stepKey, visibleChange, windowCommand } from "../core/routine"
import { icon } from "./icons"
import { bind, button, dialog, el, input, q, select, text, value } from "./dom"
import { setupTalk } from "./talk"
import { setupPreferences } from "./preferences"
import { copy } from "./strings"

declare global { interface Window { sky:API } }
const api = window.sky
const t = (id:string) => copy[id]?.[settings.language==="zh"?1:0] ?? id
const imageURL = (data:string) => "data:image/jpeg;base64,"+data
const command = el("input") as HTMLTextAreaElement
const mode = ()=> select("mode").value as Sharing
const demoId = "demo"
let settings:Settings
let targets:Target[] = []
let current = demoId
let frame:Snapshot|undefined
let plan:Plan|undefined
let excluded = new Set<number>()
let saved = false, note = "", showBoxes = false, running = false, revision = 0
let demoLabels:Label[] = []
type Routine = {goal:string,steps:string[],index:number,done:Intent["kind"][],auto:boolean,demo?:boolean,
  guide?:boolean,scope?:string,last?:string,report?:boolean}
let routine:Routine|undefined
let floating=false, live=false
let recent:string[]=[]
let autoTimer=0
let preferences=""
let pace=1350
let voiceId=0, listening=false, voiceDeadline=0, voiceTimer=0
let spokenTarget:Label|undefined
let selected:Target|undefined,previous:Target|undefined
let switching:Routine|undefined
let talk:ReturnType<typeof setupTalk>
const isDemo = () => current===demoId
const labels = () => isDemo()?demoLabels:frame?.labels??[]
const provider = () => settings.providers.find(p=>p.id===settings.active)!
const profile = () => settings.profiles.find(p=>p.id===settings.active) ?? provider()

for (const item of document.querySelectorAll<HTMLElement>("[data-icon]")) item.append(icon(item.dataset.icon!))

function errorMessage(err:unknown) {
  const code = err instanceof Issue ? err.message : "unknown"
  return t(code==="refresh"?"stale":code==="storage"?"storageError":copy[code]?code:"unknown")
}
function notice(title="",message="",error=false) {
  el("resume").hidden=true
  const wrap=el("notice")
  wrap.hidden=!title
  el("privacySettings").hidden=true
  wrap.classList.toggle("error",error)
  wrap.firstElementChild!.replaceWith(icon(error?"warn":"check"))
  q("#notice strong").textContent=title
  q("#notice p").textContent=message
  if (title) wrap.scrollIntoView({block:"nearest"})
}
function showError(error:unknown) {
  notice(t("problem"),errorMessage(error),true)
  if (settings.platform!=="darwin" || !(error instanceof Issue)) return
  const pane=error.message==="screenPermission"?"screen":error.message==="controlPermission"?"control":null
  if (!pane) return
  const button=el("privacySettings")
  button.hidden=false
  button.textContent=t("privacySettings")
  button.onclick=()=>void api.openPrivacy(pane)
  if (floating) void setCompact(false)
}
function clearPlan(keepRoutine=false) {
  if (!keepRoutine) routine=undefined
  clearTimeout(autoTimer)
  el("matches").hidden=true
  el("matches").replaceChildren()
  el("previous").replaceChildren()
  el("batch").hidden=true
  input("automatic").checked=false
  el("plan").classList.remove("sequence")
  document.body.classList.remove("awaiting")
  plan=undefined
  el("plan").hidden=el("pointer").hidden=true
  text("conversation","")
  text("progress","")
  el("nextSteps").replaceChildren()
  notice()
  draw()
}
function lockWork(on:boolean,steer=false) {
  for (const part of document.querySelectorAll<HTMLElement>("header,.viewer,.assistant>.bar,.response,#modes,#mic,#voiceBar")) part.inert=on
  el("composer").inert=on && !steer
  document.body.classList.toggle("steering",on && steer)
  if (on && steer) command.placeholder=t("steer")
  else command.placeholder=placeholder()
  fitBar()
}

function stop() {
  const controlling=talk.active
  talk.end()
  if (controlling) frame=undefined
  endVoice()
  follow(false)
  revision++
  running=false
  el("busy").hidden=true
  lockWork(false)
  void api.cancel(!frame)
  clearPlan()
  if (!isDemo() && !frame) renderSource()
  help()
  command.focus()
}
// A user pause can resume with a fresh still. When the feed itself
// disappears, discard its identity as well and require a new selection.
function lostSource() {
  current=""
  selected=previous=frame=undefined
  excluded.clear()
  showBoxes=false
  stop()
  showError(new Issue("sourceLost"))
}
async function work<T>(name:string,fn:()=>Promise<Reply<T>>,done:(v:T)=>void,retryDraft="") {
  const id=++revision
  running=true
  el("busy").hidden=false
  q("#busy span").textContent=t(name)
  lockWork(true,name!=="waiting" && !isDemo() && !!current && !command.disabled)
  try {
    const result=await fn()
    if (revision===id) done(value(result))
  } catch (err) {
    if (revision!==id) return
    if (retryDraft && !command.value) command.value=retryDraft
    clearPlan()
    if (!isDemo() && !frame) renderSource()
    help()
    showError(err)
  } finally {
    if (revision===id) {
      running=false
      el("busy").hidden=true
      lockWork(false)
    }
  }
}

function translate() {
  preferences=settings.controls.instructions
  pace=settings.controls.pace
  document.documentElement.dataset.theme=settings.controls.theme
  document.documentElement.lang=settings.language==="zh"?"zh-CN":"en"
  document.body.classList.toggle("mac",settings.platform==="darwin")
  for (const item of document.querySelectorAll<HTMLElement>("[data-t]")) item.textContent=t(item.dataset.t!)
  for (const item of document.querySelectorAll<HTMLElement>("[data-tip]")) {
    item.title=t(item.dataset.tip!)
    item.setAttribute("aria-label",item.title)
  }
  text("language",settings.language==="zh"?"EN":"中文")
  text("shortcut",settings.shortcut)
  text("interrupt",settings.interrupt?t("stopKey")+"  "+settings.interrupt:"Esc")
  updateLayout()
  input("filter").placeholder=t("search")
  input("filterTargets").placeholder=t("filterTargets")
  const field=select("provider")
  field.replaceChildren(...settings.providers.map(p=>new Option(p.name,p.id)))
  field.value=settings.active
  renderSource()
}

function sourceTitle() {
  const name=frame?.target.name ?? (selected?.id===current ? selected.name:undefined)
  const short=floating && name?name.replace(/^(?:Google Chrome|Microsoft Edge|Safari|Firefox) — /u,""):name
  text("title",isDemo()?t("board"):short??t("choose"))
  button("source").title=name??t("choose")
}

function renderSource() {
  const demo=isDemo()
  const sharing=mode()
  if (frame) selected=frame.target
  document.body.classList.toggle("demo",demo)
  el("live").hidden=!frame
  el("talk").hidden=demo || !current || selected?.id!==current
  button("talk").disabled=!settings.interrupt || !!excluded.size
  button("annotate").disabled=!demo && !frame
  const shot=el("shot") as HTMLImageElement
  el("trip").hidden=!demo
  shot.hidden=!frame
  el("preview").hidden=!demo && !frame
  el("empty").hidden=demo || !!frame
  q("#empty p").textContent=t(current?"pausedPreview":"empty")
  text("choose",t(current?"refresh":"choose"))
  if (frame) shot.src=imageURL(frame.image)
  else shot.removeAttribute("src")
  el("demoBadge").hidden=!demo
  sourceTitle()
  const modes=[new Option(t("local"),"local")]
  if (!demo && current) {
    modes.push(new Option(provider().name+" · "+t("text"),"text"))
    if (provider().vision) modes.push(new Option(provider().name+" · "+t("image"),"image"))
  }
  select("mode").replaceChildren(...modes)
  if (!frame && current && modes.some(m=>m.value===sharing)) select("mode").value=sharing
  select("mode").disabled=demo||!current
  button("labels").disabled=button("inspect").disabled=!demo&&!frame
  button("refresh").disabled=!current
  command.disabled=button("send").disabled=!current
  button("mic").disabled=!demo&&!frame
  renderTrip()
  help()
  draw()
}

function renderTrip() {
  if (!isDemo()) return
  text("myTrips",t("myTrips")+" ("+Number(saved)+")")
  el("saveTrip").setAttribute("aria-pressed",String(saved))
  el("saveTrip").classList.toggle("saved",saved)
  q("#saveTrip span").textContent=t(saved?"saved":"saveTrip")
  text("note",note || t("note"))
  const stage=el("trip").getBoundingClientRect()
  demoLabels=Array.from(document.querySelectorAll<HTMLElement>("[data-label]")).map(target=>{
    const b=target.getBoundingClientRect()
    const id=Number(target.dataset.label),text=target.textContent?.trim()??""
    if (!stage.width || !stage.height) return {...(demoLabels.find(b=>b.id===id)??{x:0,y:0,w:1,h:1}),id,text}
    return {id,text,x:(b.left-stage.left)/stage.width,
      y:(b.top-stage.top)/stage.height,w:b.width/stage.width,h:b.height/stage.height}
  })
  if (plan && "label" in plan) {
    const id=plan.label; const label=demoLabels.find(b=>b.id===id)
    if (label && "x" in plan) { plan.x=label.x+label.w/2; plan.y=label.y+label.h/2 }
  }
}

function chooseMatch(id:number) {
  if (plan?.kind!=="answer" || !plan.options?.labels.includes(id) || !routine || running) return
  routine.auto=false
  routine.steps[routine.index]=t(plan.options.kind==="point"?"find":"click")+"#"+id
  clearPlan(true)
  propose()
}

// Choices only come from local matching. Revisiting an ambiguous step must
// never discard the rest of the user's list or implicitly confirm a click.
function showChoices(ids:number[]) {
  const list=el("matches")
  list.hidden=false
  list.replaceChildren()
  for (const id of ids) {
    const item=labels().find(b=>b.id===id)
    if (!item) continue
    const btn=document.createElement("button")
    const number=document.createElement("b")
    number.textContent="#"+id
    const title=document.createElement("span")
    title.textContent=item.text
    btn.append(number,title,icon("next"))
    btn.title=item.text
    btn.onclick=()=>chooseMatch(id)
    const highlight=(on:boolean)=>document.getElementById("box-"+id)?.classList.toggle("hovered",on)
    btn.onmouseenter=btn.onfocus=()=>highlight(true)
    btn.onmouseleave=btn.onblur=()=>highlight(false)
    list.append(btn)
  }
}

function draw() {
  const boxes=el("boxes")
  boxes.replaceChildren()
  el("labels").setAttribute("aria-pressed",String(showBoxes))
  q("#inspect span").textContent=live?t("inspect"):labels().length+" "+t("rows")
  el("pointer").hidden=true
  if (live) return
  const active=plan && "x" in plan ? plan : undefined
  for (const b of labels()) {
    const marked=active?.label===b.id
    const choice=plan?.kind==="answer" && plan.options?.labels.includes(b.id)
    const tentative=spokenTarget===b && !plan
    if (!showBoxes && !marked && !choice && !tentative) continue
    const box=document.createElement("button")
    box.className="box"+(marked?" active":tentative?" tentative":"")
    box.tabIndex=marked || tentative || isDemo()?-1:0
    box.inert=marked || tentative || isDemo()
    box.id="box-"+b.id
    box.title=b.text
    box.setAttribute("aria-label","#"+b.id+" "+b.text)
    Object.assign(box.style,{left:b.x*100+"%",top:b.y*100+"%",width:b.w*100+"%",height:b.h*100+"%"})
    if (!marked && !tentative) {
      const id=document.createElement("b")
      id.textContent=String(b.id)
      box.append(id)
      box.onclick=()=>choice?chooseMatch(b.id):local(t("click")+"#"+b.id)
    }
    boxes.append(box)
  }
  if (active) {
    const target=labels().find(b=>b.id===active.label)
    const p=el("pointer")
    p.hidden=false
    const x=target && isDemo()?target.x+target.w*.38:active.x
    const y=target && isDemo()?target.y+target.h*.85:active.y
    p.classList.toggle("flip",x>.86)
    p.classList.toggle("up",y>.85)
    Object.assign(p.style,{left:100*x+"%",top:100*y+"%"})
    text("pointerText",t(active.kind).trim())
  }
}

function example(name:string,label:string,fn:()=>void) {
  const item=document.createElement("button")
  const span=document.createElement("span")
  span.className="grow"
  span.textContent=label
  item.append(icon(name),span,icon("next"))
  item.onclick=fn
  el("examples").append(item)
}
function placeholder() {
  return t(!frame && current && !isDemo()?"pausedInput":mode()==="local"?"placeholder":"ask")
}
function help() {
  const offline=mode()==="local"
  const demo=isDemo()
  const active=!!plan
  text("privacy",t(live?"following":offline?"private":"review"))
  text("hint",t(offline?"enter":"sendHint"))
  command.placeholder=placeholder()
  command.setAttribute("aria-label",command.placeholder)
  el("help").hidden=active&&!demo
  const paused=!demo && current && !frame
  text("helpTitle",t(paused?"pausedTitle":active?"also":"ready"))
  text("helpText",active||paused?"":t(offline?"localHelp":"cloudHelp"))
  el("examples").replaceChildren()
  if (demo) {
    example("search",t("find")+"“"+(note||t("note"))+"”",()=>local(t("find")+"#2"))
    example("pencil",t("type")+"“"+t("sample")+"”",()=>local(t("type")+t("sample")))
    if (!active) example("cursor",t("click")+t(saved?"saved":"saveTrip"),demoPlan)
    if (!active) example("window",t("existing"),openPicker)
  } else if (!frame) {
    if (current) example("refresh",t("refresh"),()=>choose(current))
    example("window",t("choose"),openPicker)
    example("compass",t("demo"),()=>choose(demoId))
  } else if (offline) {
    if (frame.labels.length) example("search",t("inspect"),()=>review())
    example("scroll",t("down"),()=>local(t("down")))
    example("steps",t("trySequence"),()=>notice(t("trySequence"),t("guide")))
    example("pencil",t("type")+"…",()=>{ command.value=t("type");command.focus() })
  } else {
    for (const key of ["summary","where"]) example("steps",t(key),()=>{ command.value=t(key);command.focus() })
  }
}

function present(next:Plan,request:string) {
  plan=next
  notice()
  text("conversation",request)
  el("plan").hidden=false
  document.body.classList.add("awaiting")
  text("kind",t(next.kind==="answer"?mode()==="local"?"multiple":"answer":"plan"))
  const label="label" in next ? labels().find(b=>b.id===next.label)?.text : ""
  const gap=settings.language==="zh" && label && /^[a-z0-9#]/iu.test(label)?" ":""
  const headline=next.kind==="answer"?"":next.kind==="type"?t("type")+"“"+next.text+"”":
    next.kind==="press"?t("press")+t("key"+next.key):next.kind==="scroll"?
      t(next.direction)+(next.distance?t(next.distance==="small"?"smallStep":"pageStep"):""):t(next.kind)+gap+(label||t("at"))
  text("headline",headline)
  const details=next.kind==="answer"?next.message:
    [next.message,t(isDemo()?"readyDemo":next.kind==="type"?"sensitive":next.kind==="press"?"keyHint":"readyReal")].filter(Boolean).join("\n")
  if (next.kind==="answer" && next.options) {
    showChoices(next.options.labels)
    text("detail",t("pickOne"))
  } else text("detail",details)
  el("detail").classList.toggle("answer",next.kind==="answer")
  el("actions").hidden=next.kind==="answer"
  text("confirm",t(isDemo()?"runDemo":next.kind==="point"?"show":"confirm"))
  timeline(next)
  q(".response").scrollTop=0
  if (floating && frame && "x" in next) {
    const expected=next.ticket
    void api.annotate(frame.token,expected).then(result=>{
      if (!result.ok && plan?.ticket===expected) void setCompact(false)
    })
  }
  draw()
  help()
}

function local(instruction:string) {
  endVoice()
  select("mode").value="local"
  command.value=instruction
  submit()
}
function demoPlan() {
  if (saved || note) return local(t("click")+t(saved?"saved":"saveTrip"))
  clearPlan()
  select("mode").value="local"
  command.value=""
  routine={goal:t("demoGoal"),steps:[t("click")+t("saveTrip"),t("type")+t("sample")],index:0,done:[],auto:true,demo:true}
  propose()
}
function timeline(next:Plan) {
  const task=routine
  if (!task || next.kind==="answer") return
  const total=task.steps.length
  const group=total>1
  const guided=total===0
  el("plan").classList.toggle("sequence",group)
  if (group || guided && task.index) {
    text("conversation",task.goal)
    text("progress",String(task.index+1)+(group?" / "+total:""))
    if (task.demo) text("detail",t("demoExplanation"))
    else if (next.kind!=="type" && next.kind!=="press" && group) text("detail",t("chainHint"))
    const append=(root:string,label:string)=>{
      const row=document.createElement("div")
      row.textContent=label
      el(root).append(row)
    }
    task.steps.slice(0,task.index).forEach(step=>append("previous",step))
    task.steps.slice(task.index+1).forEach(step=>append("nextSteps",task.demo?t("reminder"):step))
    timelineMode()
    input("automatic").checked=task.auto
  }
  if (task.scope && task.index+1<maxSteps && !(next.last && mode()==="text")) text("detail",el("detail").textContent+"\n"+t("guideActive"))
  if (!isDemo() && task.index>0) text("confirm",t("nextStep"))
}
function remember(instruction:string) {
  if (isDemo() || mode()!=="local" || routine?.steps.some(step=>windowCommand(step)) || /(?:输入|键入|填写|type\s|fill\s|password|secret|验证码|密钥|密码)/iu.test(instruction)) return
  recent=[instruction,...recent.filter(line=>line!==instruction)].slice(0,10)
}
function history() {
  const root=el("recentRows")
  root.replaceChildren()
  if (!recent.length) root.textContent=t("noRecent")
  for(const row of recent) {
    const item=document.createElement("button")
    item.textContent=row
    item.onclick=()=>{
      dialog("recents").close()
      clearPlan()
      select("mode").value="local"
      command.value=row
      help()
      command.focus()
    }
    root.append(item)
  }
  dialog("recents").showModal()
}
// An interrupted action consumes its snapshot. Read the window again
// before resuming any command. The user's draft remains editable.
function readAgain(next:()=>void) {
  if (running || !current || isDemo()) return
  const sharing=mode(),expected=revision+1
  void work("reading",()=>api.capture(current),fresh=>{
    frame=fresh
    renderSource()
    select("mode").value=sharing
    help()
    queueMicrotask(()=>{ if (revision===expected && frame===fresh) next() })
  })
}
function submit() {
  if (running || talk.active) return
  const instruction=command.value.trim()
  if (!instruction) {command.focus();return}
  if (live) return freeze(submit)
  if (!frame && current && !isDemo()) return readAgain(submit)
  clearPlan()
  if (!isDemo() && !frame) return
  try {
    const steps=mode()==="local"?splitCommands(instruction):[]
    routine={goal:instruction,steps:isDemo()?steps:searchSteps(steps),index:0,done:[],auto:false}
    propose()
  } catch(err) {
    help()
    notice(t("problem"),errorMessage(err),true)
  }
}
function propose() {
  const task=routine
  if (!task) return
  const instruction=task.steps[task.index]??task.goal
  const change=windowCommand(instruction)
  if (change && !isDemo() && mode()==="local") return pickWindow(task,change)
  if (isDemo()) {
    try {
      const action=localIntent(instruction,demoLabels,settings.language)
      if (action.kind==="scroll" || action.kind==="press") throw new Issue("noMatch")
      present({...action,ticket:demoId},instruction)
      command.value=""
    } catch(err) {
      clearPlan()
      help()
      command.value=instruction
      notice(t("problem"),errorMessage(err),true)
    }
  } else if (frame) {
    if (mode()==="local") requestPlan(instruction)
    else review(instruction)
  }
}
function requestPlan(instruction:string,follow=false) {
  if (!frame) return
  const task=routine
  const query={token:frame.token,instruction,sharing:mode(),omit:Array.from(excluded),
    follow:follow?profile():undefined,report:task?.report,completed:task?.done,preferences:mode()==="local"?"":preferences}
  command.value=""
  void work(mode()==="local"?"reading":"thinking",()=>api.plan(query),result=>{
    if (task && mode()!=="local" && result.kind!=="answer" && frame) {
      const currentStep=stepKey(result,frame)
      if (task.last===currentStep) {
        clearPlan()
        void api.cancel(false)
        command.value=instruction
        help()
        notice(t("pause"),t("stalled"))
        return
      }
      task.last=currentStep
    }
    if (task?.auto && task.index && !canAdvance(result,instruction,labels(),task.done.at(-1)!)) task.auto=false
    present(result,instruction)
    if (task?.auto && task.index && result.kind!=="answer") {
      text("detail",t("autoCheck"))
      queueMicrotask(()=>void countdown(result.ticket))
    } else if (mode()==="local" && task?.index && frame && !floating) {
      void api.nextStep(frame.token,0)
    }
  },instruction)
}
async function countdown(ticket:string) {
  if (ticket!==plan?.ticket || !routine?.auto || running) return
  if (!frame) return
  const result=await api.nextStep(frame.token,pace)
  if (ticket!==plan?.ticket || !routine?.auto || running) return
  if (!result.ok || !result.value || document.querySelector("dialog[open]")) {
    pauseSequence()
    return
  }
  execute(true)
}
function pauseSequence() {
  if (!routine?.auto || routine.demo || !plan) return
  routine.auto=false
  input("automatic").checked=false
  text("detail",t("pause"))
  clearTimeout(autoTimer)
}
function execute(automatic=false) {
  if (!plan || running || talk.active || plan.kind==="answer") return
  endVoice()
  const task=routine, action=plan
  if (task) {
    if (!el("batch").hidden) task.auto=input("automatic").checked
    if (task.index===0) remember(task.goal)
    task.index++
    task.done.push(action.kind)
    task.report=action.last
  }
  if (isDemo()) {
    if (plan.kind==="click" && plan.label===1) saved=!saved
    if (plan.kind==="type") note=plan.text
    const edit=plan.kind==="click" && plan.label===2
    const point=plan.kind==="point"
    clearPlan(true)
    renderTrip()
    draw()
    help()
    if (task && task.index<task.steps.length) {
      propose()
      if (task.demo && plan) {
        const expected=plan
        autoTimer=window.setTimeout(()=>{ if (plan===expected && routine===task) execute() },680)
      }
      return
    }
    routine=undefined
    if (edit) {command.value=t("type"); command.focus()}
    if (point) {
      el("pointer").hidden=false
      const old=revision
      window.setTimeout(()=>{if (old===revision && !plan) el("pointer").hidden=true},2200)
    }
    notice(t("doneDemo"),t("tryReal"))
    return
  }
  const {ticket}=action
  const previousMode=mode()
  const before=action.last && previousMode==="text"?labels():undefined
  clearPlan(true)
  // Keep the prior image visible but inert until the new frame is ready.
  frame=undefined
  excluded.clear()
  const id=current
  const request=revision+1
  void work("acting",async():Promise<Reply<Snapshot|null>>=>{
    const more=!!task && !before && task.index<(previousMode==="local"?task.steps.length:maxSteps)
    const result=await api.execute(ticket,automatic,more)
    if (!result.ok) return result
    await new Promise(resolve=>setTimeout(resolve,520))
    if (revision!==request) return {ok:false,error:"cancelled"}
    q("#busy span").textContent=t("reading")
    const refreshed=await api.capture(id)
    // A click may close a window or start a slow page load. Never retry the action.
    return {ok:true,value:refreshed.ok?refreshed.value:null}
  },result=>{
    if (!result && task && previousMode==="local" && windowCommand(task.steps[task.index]??"")) {
      renderSource()
      queueMicrotask(()=>{if (routine===task && revision===request) propose()})
      return
    }
    if (result) {
      frame=result
      renderSource()
      select("mode").value=previousMode
      help()
      if (task && previousMode==="local" && task.index<task.steps.length) {
        command.value=task.steps[task.index]
        queueMicrotask(()=>{if (routine===task && revision===request) propose()})
        return
      }
      const many=task && task.steps.length>1
      notice(t(many?"finished":"done"),many?t("doneCount")+" · "+task.index:t("updated"))
      if (before) {
        // Direct text commands finish with a local comparison. This cannot
        // issue another model request or offer a duplicate action.
        const change=visibleChange(before,result.labels,action)
        if (change) notice(t("done"),t("appeared")+" · "+change)
        if (settings.controls.refocus) void api.nextStep(result.token,0)
        routine=undefined
      } else if (task && previousMode!=="local" && task.index<maxSteps) offerNext(task,result)
      else {
        if (settings.controls.refocus) void api.nextStep(result.token,0)
        if (task && previousMode!=="local") notice(t("done"),t("taskLimit"))
        routine=undefined
      }
      requestAnimationFrame(()=>command.focus())
    } else {
      routine=undefined
      renderSource()
      notice(t("done"),t("refreshHint"))
      el("examples").replaceChildren()
      example("refresh",t("refresh"),()=>choose(current))
      example("window",t("another"),openPicker)
    }
  })
}

// Only a still has target IDs and can enter a review. Live pixels stay in
// the viewer while typing and dictating, never in a model request.
let feedId=0
function follow(on:boolean, keepPicture=false) {
  if (on===live || on && (!frame || excluded.size>0)) return
  const id=++feedId
  live=on
  el("live").setAttribute("aria-pressed",String(live))
  q("#live span").textContent=t(live?"pauseLive":"live")
  el("live").title=t(live?"pauseLiveHint":"liveHint")
  el("live").setAttribute("aria-label",el("live").title)
  text("privacy",t(live?"following":mode()==="local"?"private":"review"))
  if (live) showBoxes=false
  draw()
  fitBar()
  if (live && frame) {
    void api.watch(frame.token).then(result=>{
      if (id!==feedId) return
      follow(false)
      if (!result.ok && result.error!=="cancelled") lostSource()
    })
  } else {
    void api.cancel(false)
    if (frame && !keepPicture) (el("shot") as HTMLImageElement).src=imageURL(frame.image)
  }
}

function freeze(next:()=>void=()=>{}) {
  if (!live || !frame) return
  const {token}=frame
  const sharing=mode()
  follow(false,true)
  frame=undefined
  const expected=revision+1
  void work("reading",()=>api.observe(token),fresh=>{
    frame=fresh
    renderSource()
    select("mode").value=sharing
    help()
    if (listening) markSpeech(command.value)
    queueMicrotask(()=>{ if (expected===revision && frame===fresh) next() })
  })
}

let lastHeight=0
function fitBar() {
  if (!floating) { lastHeight=0; return }
  const showingDialog=!!document.querySelector("dialog[open]")
  const answerHeight=plan?.kind==="answer" && plan.options?Math.min(370,80+plan.options.labels.length*42):184
  const height=showingDialog?658:102+(!listening&&!talk.active?0:42)+(
    live||talk.active?296:running?62:!el("plan").hidden ? plan?.kind==="answer"?answerHeight:80 : !el("notice").hidden?74:0)
  if (height!==lastHeight) {
    lastHeight=height
    void api.compactSize(height)
  }
}
function updateLayout() {
  sourceTitle()
  document.body.classList.toggle("floating",floating)
  el("compact").setAttribute("aria-pressed",String(floating))
  q("#compact span").textContent=t(floating?"expand":"compact")
  el("compact").title=t(floating?"expand":"compact")
  el("compact").setAttribute("aria-label",el("compact").title)
  q("#compact i").replaceWith(icon(floating?"expand":"compact"))
  fitBar()
}
async function setCompact(on:boolean) {
  pauseSequence()
  const result=await api.compact(on)
  if (!result.ok) return notice(t("problem"),errorMessage(new Issue(result.error)),true)
  floating=result.value
  updateLayout()
  if (floating && !talk.active && plan && "x" in plan && frame) void api.annotate(frame.token,plan.ticket)
  if (plan) timelineMode()
  requestAnimationFrame(()=>command.focus())
}
function timelineMode() {
  el("batch").hidden=floating || !routine || routine.steps.length<=routine.index+1 || isDemo() || !settings.interrupt
}

async function refreshWindows() {
  const request=revision
  const control=button("refreshWindows")
  const currentPicker=()=>dialog("picker").open && request===revision
  control.disabled=true
  targets=[]
  showTargets()
  try {
    const result=await api.targets()
    if (!currentPicker()) return
    const items=value(result)
    targets=switching?items.filter(item=>item.id!==current):items
    control.disabled=false
    showTargets()
  } catch (err) {
    if (currentPicker()) text("windows",errorMessage(err))
  } finally {
    if (currentPicker()) control.disabled=false
  }
}

function showTargets() {
  const root=el("windows")
  root.replaceChildren()
  if (button("refreshWindows").disabled) { root.textContent=t("waiting");return }
  const term=input("filter").value.toLocaleLowerCase()
  const options=switching?targets:[...targets,{id:"new-site",name:t("website")},{id:demoId,name:t("board")+" · "+t("demo")}]
  for (const item of options) {
    if (!item.name.toLocaleLowerCase().includes(term)) continue
    const b=document.createElement("button")
    const span=document.createElement("span")
    span.textContent=item.name
    b.title=item.name
    b.append(icon(item.id===demoId?"compass":item.id==="new-site"?"globe":"window"),span)
    b.onclick=()=>{
      const task=switching
      switching=undefined
      dialog("picker").close()
      if (item.id==="new-site") void api.site()
      else choose(item.id,task)
    }
    root.append(b)
  }
  if (!root.childElementCount) root.textContent=t("noWindows")
}
function openPicker() { pickWindow() }

function pickWindow(task?:Routine,change?:ReturnType<typeof windowCommand>) {
  endVoice()
  follow(false)
  clearPlan(!!task)
  if (task) task.auto=false
  help()
  const snapshot=frame
  const request=revision+1
  void work("waiting",async():Promise<Reply<Target[]>>=>{
    if (task && snapshot && !floating) await api.nextStep(snapshot.token,0)
    if (request!==revision) return {ok:false,error:"cancelled"}
    return api.targets()
  },items=>{
    switching=task
    button("refreshWindows").disabled=false
    targets=task?items.filter(item=>item.id!==current):items
    const last=change?.previous && targets.find(item=>item.id===previous?.id && item.name===previous.name)
    input("filter").value=last?last.name:change?.query??""
    q("#picker h2").textContent=task?t("switchWindow")+" · "+(task.index+1)+" / "+task.steps.length:t("choose")
    q("#picker p").textContent=task?t("switchHint"):t("pickHint")
    showTargets()
    dialog("picker").showModal()
    input("filter").focus()
    input("filter").select()
  })
}

function choose(id:string,task?:Routine) {
  const choice=targets.find(item=>item.id===id)
  if (task && (!choice || task!==routine)) return
  if (id!==current) {
    if (selected?.id===current) previous=selected
    selected=choice
  }
  endVoice()
  follow(false)
  const sharing=current===id?mode():"local"
  if (id!==current) command.value=""
  current=id
  clearPlan(!!task)
  frame=undefined
  showBoxes=false
  excluded.clear()
  if (isDemo()) {
    saved=false
    note=""
    void api.cancel(true)
    renderSource()
    demoPlan()
  } else {
    renderSource()
    const request=revision+1
    void work("reading",()=>api.capture(id,task?choice?.name:undefined),result=>{
      frame=result
      renderSource()
      select("mode").value=sharing
      help()
      if (task && task===routine) {
        if (++task.index<task.steps.length) {
          command.value=task.steps[task.index]
          queueMicrotask(()=>{ if (task===routine && request===revision) propose() })
        } else {
          routine=undefined
          notice(t("switched"),result.target.name)
        }
      }
    })
  }
}

// Consent for automatic follow-up reads is limited to a single local
// integration, one named window and the mode shown in the review dialog.
function localScope() {
  const {endpoint,model,id}=profile()
  if (!provider().local || !settings.interrupt || excluded.size || !frame || mode()==="local") return
  return JSON.stringify([id,endpoint,model,mode(),frame.target.id,frame.target.name])
}
function updateGuide() {
  const on=input("guide").checked
  const device=!!localScope()
  text("guideText",t(device?mode()==="image"?"guideImage":"guideText":"guideReview"))
  text("approve",t(on && device?"approveTask":"approve"))
}

function offerNext(task:Routine,fresh:Snapshot) {
  const resume=()=>{
    if (routine!==task || frame!==fresh || running || live || talk.active) return
    clearPlan(true)
    propose()
  }
  el("examples").replaceChildren()
  example("steps",t(task.report?"checkResult":"continueTask"),resume)
  example("refresh",t("refresh"),()=>choose(current))
  el("resume").hidden=false
  bind("resume",resume)
  if (!task.guide && floating && !settings.controls.refocus) return
  const expected=revision
  void api.nextStep(fresh.token,0).then(result=>{
    if (task!==routine || revision!==expected || fresh!==frame || running || !task.guide ||
        live || document.hidden || document.querySelector("dialog[open]")) return
    if (!result.ok || !result.value) {
      task.guide=false
      task.scope=undefined
      return
    }
    if (task.scope && task.scope===localScope()) {
      clearPlan(true)
      requestPlan(task.goal,true)
    } else {
      task.scope=undefined
      resume()
    }
  })
}

function updateCount() {
  button("talk").disabled=!frame || !settings.interrupt || !!excluded.size
  text("count",`${labels().length-excluded.size} / ${labels().length} ${t("rows")}`)
}
function review(instruction=""):void {
  endVoice()
  if (live) return freeze(()=>review(instruction))
  pauseSequence()
  const image=!!instruction && mode()==="image"
  if (image && excluded.size) { notice(t("problem"),t("hidden"),true);return }
  text("reviewTitle",t(instruction?"preview":"inspect"))
  text("explain",t(image?"imageHint":instruction?"textHint":isDemo()?"inspectHint":"inspectList"))
  input("filterTargets").value=""
  el("filterTargets").hidden=labels().length<5 || !!instruction
  const rows=[profile().endpoint,profile().model+" · "+instruction]
  if (preferences) rows.push(t("prefs")+" · "+preferences)
  if (routine?.done.length) rows.push(t("previousActions")+" · "+routine.done.join(", "))
  if (routine?.report) rows.push(t("reportOnly"))
  text("summary",instruction?rows.join("\n"):"")
  const pic=el("imageReview") as HTMLImageElement
  pic.hidden=!image
  if (image && frame) pic.src=imageURL(frame.image)
  el("records").replaceChildren()
  for (const b of labels()) {
    const row=document.createElement("label")
    const check=document.createElement("input")
    check.type="checkbox"
    check.checked=!excluded.has(b.id)
    check.disabled=image||isDemo()
    check.onchange=()=>{
      if (check.checked) excluded.delete(b.id)
      else excluded.add(b.id)
      input("guide").checked=false
      updateGuide()
      updateCount()
    }
    const id=document.createElement("b")
    id.textContent="#"+b.id
    row.append(check,id,b.text)
    if (b.role) row.dataset.role=t("role_"+b.role)
    const unit=document.createElement("div")
    unit.className="targetRow"
    unit.append(row)
    if (!instruction && !isDemo()) {
      const action=document.createElement("button")
      action.className="icon"
      action.title=t("targetHint")+" · #"+b.id
      action.setAttribute("aria-label",action.title)
      action.append(icon("cursor"))
      action.onclick=()=>{dialog("review").close();local(t("click")+"#"+b.id)}
      unit.append(action)
    }
    el("records").append(unit)
  }
  el("toggleRow").hidden=image||isDemo()
  button("approve").hidden=!instruction
  const task=routine
  const follow=!!instruction && !!task && !task.report && task.index+1<maxSteps
  el("followTask").hidden=!follow
  input("guide").checked=follow && !!task?.guide && !provider().local
  input("guide").onchange=updateGuide
  updateGuide()
  bind("approve",()=>{
    dialog("review").close()
    if (!instruction || task!==routine) return
    if (task) {
      task.guide=follow && input("guide").checked
      task.scope=task.guide?localScope():undefined
    }
    requestPlan(instruction)
  })
  updateCount()
  dialog("review").showModal()
}
function setChecked(checked:boolean) {
  for(const child of document.querySelectorAll<HTMLInputElement>("#records input")) {
    if(child.checked!==checked) child.click()
  }
}
// A partial utterance can change. Draw only a local, tentative outline.
// This path does not create a ticket, call a model or actuate the target.
function markSpeech(phrase="") {
  let candidate:Label|undefined
  if (phrase && !running && !live && mode()==="local") {
    if (plan) { clearPlan();help();void api.cancel(false) }
    try {
      const [first]=splitCommands(phrase)
      const intent=localIntent(first,labels(),settings.language)
      if ("label" in intent) candidate=labels().find(b=>b.id===intent.label)
    } catch { /* A partial transcript may not be a command yet. */ }
  }
  if (candidate===spokenTarget) return
  spokenTarget=candidate
  text("spokenTarget",candidate?"#"+candidate.id+" "+candidate.text:"")
  draw()
}

function endVoice() {
  if (!listening) return
  listening=false
  markSpeech()
  voiceId++
  clearInterval(voiceTimer)
  el("voiceBar").hidden=true
  el("mic").setAttribute("aria-pressed","false")
  el("mic").setAttribute("aria-label",t("mic"))
  void api.mute()
}
function beginVoice() {
  if (running || command.disabled) return
  clearPlan()
  help()
  listening=true
  const session=settings.controls.voice==="session"
  const id=++voiceId
  voiceDeadline=Date.now()+(session?90000:40000)
  el("voiceBar").hidden=false
  el("mic").setAttribute("aria-pressed","true")
  el("mic").setAttribute("aria-label",t("endVoice"))
  const update=()=>{
    const seconds=Math.ceil((voiceDeadline-Date.now())/1000)
    text("voiceStatus",t("listeningShort")+(session?" · "+seconds+"s":""))
    if (seconds<=0 || document.hidden) endVoice()
  }
  update()
  voiceTimer=window.setInterval(update,350)
  void hear(id,session)
}
async function hear(id:number,session:boolean) {
  if (id!==voiceId) return
  if (running || document.querySelector("dialog[open]")) {
    window.setTimeout(()=>void hear(id,session),350)
    return
  }
  const result=await api.listen(settings.language)
  if (id!==voiceId) return
  if (!result.ok) {
    endVoice()
    notice(t("problem"),errorMessage(new Issue(result.error)),true)
    return
  }
  markSpeech()
  const transcript=result.value.slice(0,500)
  if (session && /^(?:stop|cancel|停止|取消|停下|别听了)[。.!！]?$/iu.test(transcript.trim())) {
    stop()
    command.value=""
    return
  }
  command.value=transcript
  if (!session || mode()!=="local") {
    endVoice()
    command.focus()
    return
  }
  // Session mode creates previews only. Confirmation is never inferred from audio.
  if (!running) submit()
  window.setTimeout(()=>void hear(id,session),420)
}

async function start() {
  settings=value(await api.settings())
  let buffered="",speechMode:Sharing="local"
  const showFrame=(image:string)=>{ (el("shot") as HTMLImageElement).src=imageURL(image) }
  talk=setupTalk(api,{
    t,source:()=>frame,shortcut:()=>settings.interrupt,stop,
    refresh:()=>readAgain(()=>button("talk").click()),
    prepare:()=>{
      endVoice();follow(false);clearPlan();help()
      void api.cancel(false)
    },
    active:on=>{
      buffered=""
      if (on) {
        speechMode=mode()
        select("mode").value="local"
        showBoxes=false
        command.value=""
        el("help").hidden=true
        text("privacy",t("talkPrivacy"))
        text("hint",t("talkEnding"))
        command.placeholder=t("steer")
      } else select("mode").value=speechMode
      fitBar()
    },
    aim:(fresh,step)=>{
      if (fresh) {
        frame=fresh
        sourceTitle()
        showFrame(fresh.image)
      } else if (buffered) showFrame(buffered)
      buffered=""
      plan=step
      draw()
    },
    result:(result,error)=>{
      if (error?.message==="sourceLost") return lostSource()
      if (!result) {
        frame=undefined
        stop()
        if (error?.message==="takeover") notice(t("stopNow"),t("takeover"))
        else if (error) showError(error)
        else notice(t("stopNow"),t("stopHint"))
        return
      }
      const {instruction,plan:step,rest}=result
      frame=result.frame
      renderSource()
      const steps=[instruction,...rest]
      const goal=steps.join(" → ")
      routine={goal,steps,index:0,done:[],auto:false}
      if (!step && windowCommand(instruction)) return propose()
      if (!step) {
        command.value=goal
        select("mode").value=speechMode
        help()
        if (speechMode==="local") {
          clearPlan()
          showError(new Issue("noMatch"))
        } else {
          routine.steps=[]
          review(goal)
        }
      } else present(step,instruction)
      if (!floating) void api.nextStep(frame.token,0)
    }
  })
  translate()
  demoPlan()
  api.onFrame((token,image)=>{
    if (live && !running && frame?.token===token) showFrame(image)
    if (talk.isFrame(token)) {
      if (plan) buffered=image
      else showFrame(image)
    }
  })
  api.onEvent((event,detail)=>{
    if (event==="transcript" && listening && detail) {
      command.value=detail
      command.scrollTop=command.scrollHeight
      markSpeech(detail)
    }
    if (event==="stop") {
      for (const d of document.querySelectorAll<HTMLDialogElement>("dialog[open]")) d.close()
      stop()
      notice(t("stopNow"),t("stopHint"))
    }
    if (event==="focus" && !document.querySelector("dialog[open]")) command.focus()
    if (event==="quick" && !running && !document.querySelector("dialog[open]")) {
      if (frame && !floating) void setCompact(true)
      else if (!frame) openPicker()
    }
    if ((event==="existing" || event==="browser") && talk.active) stop()
    if (event==="existing" && !running && !document.querySelector("dialog[open]")) openPicker()
    if (event==="browser" && !running && !document.querySelector("dialog[open]")) choose("browser")
  })
  bind("minimize",()=>void api.windowAction("minimize"))
  bind("maximize",()=>void api.windowAction("maximize"))
  bind("closeWindow",()=>void api.windowAction("close"))
  const sizing=new MutationObserver(fitBar)
  for (const host of document.querySelectorAll("dialog,#voiceBar,#plan,#notice"))
    sizing.observe(host,{attributes:true,attributeFilter:["open","hidden"]})
  bind("compact",()=>void setCompact(!floating))
  bind("live",()=>{
    if (live) return freeze()
    if (excluded.size) { notice(t("problem"),t("liveProtected"),true); return }
    if (plan) { clearPlan(); help(); void api.cancel(false) }
    routine=undefined
    notice()
    follow(true)
  })
  bind("annotate",async()=>{
    endVoice()
    if (live) return freeze(()=>button("annotate").click())
    pauseSequence()
    const token=frame?.token??(isDemo()?demoId:"")
    const result=await api.annotate(token)
    if (!result.ok) showError(new Issue(result.error))
  })
  bind("history",()=>{endVoice();pauseSequence();if(live)freeze(history);else history()})
  input("automatic").onchange=()=>{ if (!input("automatic").checked) pauseSequence() }
  bind("saveTrip",()=>showBoxes?local(t("click")+"#1"):demoPlan())
  q(".tripNote").onclick=()=>{
    if (showBoxes) return local(t("click")+"#2")
    clearPlan()
    help()
    command.value=t("type")
    command.focus()
  }
  bind("site",()=>{endVoice();follow(false);pauseSequence();void api.site()})
  bind("existing",openPicker)
  bind("source",openPicker)
  el("shot").onclick=event=>{
    if (!frame || running) return
    endVoice()
    const box=el("shot").getBoundingClientRect()
    const x=(event.clientX-box.left)/box.width,y=(event.clientY-box.top)/box.height
    const mark=()=>{
      if (!frame) return
      const token=frame.token
      clearPlan()
      select("mode").value="local"
      command.value=""
      void work("reading",()=>api.selectPoint(token,x,y),step=>present(step,t("marked")))
    }
    if (live) freeze(mark)
    else mark()
  }
  bind("choose",()=>current?choose(current):openPicker())
  bind("refresh",()=>choose(current))
  bind("clear",()=>{
    selected=previous=undefined
    endVoice()
    follow(false)
    current=""
    recent=[]
    clearPlan()
    frame=undefined
    targets=[]
    command.value=""
    excluded.clear()
    void api.cancel(true)
    renderSource()
  })
  bind("labels",()=>{ if (live) freeze(()=>{showBoxes=true;draw()}); else {showBoxes=!showBoxes;draw()} })
  bind("inspect",()=>review())
  bind("confirm",()=>execute())
  bind("cancel",stop)
  bind("stop",stop)
  bind("pin",async()=>{
    const on=el("pin").getAttribute("aria-pressed")!=="true"
    if ((await api.pin(on)).ok) el("pin").setAttribute("aria-pressed",String(on))
  })
  bind("language",async()=>{
    endVoice()
    if (live) return freeze(()=>button("language").click())
    const {id,model,endpoint}=profile()
    const result=await api.save({id,model,endpoint},"",settings.language==="zh"?"en":"zh",false)
    if (!result.ok) { notice(t("problem"),errorMessage(new Issue(result.error)),true); return }
    settings=result.value
    clearPlan()
    translate()
    if (isDemo()) demoPlan()
  })
  setupPreferences(api,{
    get:()=>settings, t, errorMessage,
    before:()=>{endVoice();pauseSequence();follow(false)},
    changed:next=>{settings=next;clearPlan();translate()},
    saved:name=>notice(t("savedSettings"),name),
    closed:()=>{if (plan) clearPlan();help()}
  })
  bind("all",()=>setChecked(true))
  bind("none",()=>setChecked(false))
  bind("mic",()=>{ if (listening) endVoice(); else beginVoice() })
  bind("endVoice",()=>talk.active?stop():endVoice())

  bind("refreshWindows",refreshWindows)
  input("filter").oninput=showTargets
  input("filterTargets").oninput=()=>{
    const term=input("filterTargets").value.toLocaleLowerCase().trim()
    for (const row of document.querySelectorAll<HTMLElement>("#records .targetRow")) {
      row.hidden=!row.textContent?.toLocaleLowerCase().includes(term)
    }
  }
  select("mode").onchange=()=>{ endVoice();clearPlan(); help();if (!live) void api.cancel(false) }
  for(const close of document.querySelectorAll<HTMLButtonElement>(".close")) close.onclick=()=>close.closest("dialog")!.close()
  dialog("review").onclose=()=>{
    if (dialog("review").open) return
    el("records").replaceChildren()
    el("imageReview").removeAttribute("src")
    text("summary","")
  }
  dialog("picker").onclose=()=>{
    if (dialog("picker").open) return
    if (switching && switching===routine) {
      command.value=switching.goal
      clearPlan()
      help()
    }
    switching=undefined
    el("windows").replaceChildren()
    targets=[]
  }
  el("composer").onsubmit=event=>{event.preventDefault();endVoice();submit()}
  command.oninput=()=>{
    if (talk.active || running && document.body.classList.contains("steering")) return stop()
    endVoice()
    if (plan || routine) {clearPlan();help();void api.cancel(false)}
  }
  command.onkeydown=event=>{ if(event.key==="Enter" && !event.isComposing){event.preventDefault();endVoice();submit()} }
  document.addEventListener("keydown",event=>{
    if (event.key!=="Escape") pauseSequence()
    if(event.key==="Escape" && !document.querySelector("dialog[open]")) stop()
  })
  new ResizeObserver(()=>{renderTrip();draw()}).observe(el("stage"))
}
void start()
