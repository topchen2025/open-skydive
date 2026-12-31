import type { API, Intent, Label, Plan, Reply, Settings, Sharing, Snapshot, Target } from "../core/types"
import { Issue, localIntent } from "../core/intent"
import { icon } from "./icons"
import { copy } from "./strings"

declare global { interface Window { sky:API } }
const api = window.sky
const el = (id:string) => document.getElementById(id)!
const q = (selector:string) => document.querySelector<HTMLElement>(selector)!
const dialog = (id:string) => el(id) as HTMLDialogElement
const input = (id:string) => el(id) as HTMLInputElement
const button = (id:string) => el(id) as HTMLButtonElement
const select = (id:string) => el(id) as HTMLSelectElement
const bind = (id:string,fn:()=>void) => { el(id).onclick=fn }
const t = (id:string) => copy[id]?.[settings.language==="zh"?1:0] ?? id
const text = (id:string,value:string) => { el(id).textContent=value }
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
const isDemo = () => current===demoId
const labels = () => isDemo()?demoLabels:frame?.labels??[]
const provider = () => settings.providers.find(p=>p.id===settings.active)!
const profile = () => settings.profiles.find(p=>p.id===settings.active) ?? provider()

for (const item of document.querySelectorAll<HTMLElement>("[data-icon]")) item.append(icon(item.dataset.icon!))

function value<T>(result: Reply<T>):T {
  if (!result.ok) throw new Issue(result.error)
  return result.value
}
function errorMessage(err:unknown) {
  const code = err instanceof Issue ? err.message : "unknown"
  return t(code==="refresh"?"stale":code==="storage"?"storageError":copy[code]?code:"unknown")
}
function notice(title="",message="",error=false) {
  const wrap=el("notice")
  wrap.hidden=!title
  wrap.classList.toggle("error",error)
  wrap.firstElementChild!.replaceWith(icon(error?"warn":"check"))
  q("#notice strong").textContent=title
  q("#notice p").textContent=message
  if (title) wrap.scrollIntoView({block:"nearest"})
}
function clearPlan() {
  plan=undefined
  el("plan").hidden=el("pointer").hidden=true
  text("conversation","")
  notice()
  draw()
}
function stop() {
  revision++
  running=false
  el("busy").hidden=true
  for(const part of document.querySelectorAll<HTMLElement>("main,header")) part.inert=false
  void api.cancel(false)
  clearPlan()
  help()
  command.focus()
}
async function work<T>(name:string,fn:()=>Promise<Reply<T>>,done:(v:T)=>void) {
  const id=++revision
  running=true
  el("busy").hidden=false
  q("#busy span").textContent=t(name)
  for(const part of document.querySelectorAll<HTMLElement>("main,header")) part.inert=true
  try {
    const result=await fn()
    if (revision===id) done(value(result))
  } catch (err) {
    if (revision!==id) return
    clearPlan()
    help()
    notice(t("problem"),errorMessage(err),true)
  } finally {
    if (revision===id) {
      running=false
      el("busy").hidden=true
      for(const part of document.querySelectorAll<HTMLElement>("main,header")) part.inert=false
    }
  }
}

function translate() {
  document.documentElement.lang=settings.language==="zh"?"zh-CN":"en"
  document.body.classList.toggle("mac",settings.platform==="darwin")
  for (const item of document.querySelectorAll<HTMLElement>("[data-t]")) item.textContent=t(item.dataset.t!)
  for (const item of document.querySelectorAll<HTMLElement>("[data-tip]")) {
    item.title=t(item.dataset.tip!)
    item.setAttribute("aria-label",item.title)
  }
  text("language",settings.language==="zh"?"EN":"中文")
  text("shortcut",settings.shortcut)
  input("filter").placeholder=t("search")
  const field=select("provider")
  field.replaceChildren(...settings.providers.map(p=>new Option(p.name,p.id)))
  field.value=settings.active
  renderSource()
}

function renderSource() {
  const demo=isDemo()
  const shot=el("shot") as HTMLImageElement
  el("trip").hidden=!demo
  shot.hidden=!frame
  el("preview").hidden=!demo && !frame
  el("empty").hidden=demo || !!frame
  if (frame) shot.src=imageURL(frame.image)
  else shot.removeAttribute("src")
  el("demoBadge").hidden=!demo
  text("title",demo?t("board"):frame?.target.name??t("choose"))
  button("source").title=demo?t("choose"):frame?.target.name??t("choose")
  const modes=[new Option(t("local"),"local")]
  if (!demo && frame) {
    modes.push(new Option(provider().name+" · "+t("text"),"text"))
    if (provider().vision) modes.push(new Option(provider().name+" · "+t("image"),"image"))
  }
  select("mode").replaceChildren(...modes)
  select("mode").disabled=demo||!frame
  button("labels").disabled=button("inspect").disabled=!demo&&!frame
  button("refresh").disabled=!current
  command.disabled=button("send").disabled=button("mic").disabled=!demo&&!frame
  renderTrip()
  help()
  draw()
}

function renderTrip() {
  if (!isDemo()) return
  el("saveTrip").classList.toggle("saved",saved)
  q("#saveTrip span").textContent=t(saved?"saved":"saveTrip")
  text("note",note || t("note"))
  const stage=el("trip").getBoundingClientRect()
  demoLabels=Array.from(document.querySelectorAll<HTMLElement>("[data-label]")).map(target=>{
    const b=target.getBoundingClientRect()
    return {id:Number(target.dataset.label),text:target.textContent?.trim()??"",x:(b.left-stage.left)/stage.width,
      y:(b.top-stage.top)/stage.height,w:b.width/stage.width,h:b.height/stage.height}
  })
  if (plan && "label" in plan) {
    const id=plan.label; const label=demoLabels.find(b=>b.id===id)
    if (label && "x" in plan) { plan.x=label.x+label.w/2; plan.y=label.y+label.h/2 }
  }
}

function draw() {
  const boxes=el("boxes")
  boxes.replaceChildren()
  el("labels").setAttribute("aria-pressed",String(showBoxes))
  q("#inspect span").textContent=labels().length+" "+t("rows")
  el("pointer").hidden=true
  const active=plan && "x" in plan ? plan : undefined
  for (const b of labels()) {
    const marked=active?.label===b.id
    if (!showBoxes && !marked) continue
    const box=document.createElement("button")
    box.className="box"+(marked?" active":"")
    box.tabIndex=marked?-1:0
    box.title=b.text
    box.setAttribute("aria-label","#"+b.id+" "+b.text)
    Object.assign(box.style,{left:b.x*100+"%",top:b.y*100+"%",width:b.w*100+"%",height:b.h*100+"%"})
    if (!marked) {
      const id=document.createElement("b")
      id.textContent=String(b.id)
      box.append(id)
      box.onclick=()=>local(t("click")+"#"+b.id)
    }
    boxes.append(box)
  }
  if (active) {
    const target=labels().find(b=>b.id===active.label)
    const p=el("pointer")
    p.hidden=false
    const x=target && isDemo()?target.x+target.w*.73:active.x
    const y=target && isDemo()?target.y+target.h*.85:active.y
    p.classList.toggle("flip",x>.88)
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
function help() {
  const offline=mode()==="local"
  const demo=isDemo()
  const active=!!plan
  text("privacy",t(offline?"private":"review"))
  text("hint",t(offline?"enter":"sendHint"))
  command.placeholder=t(offline?"placeholder":"ask")
  command.setAttribute("aria-label",command.placeholder)
  el("help").hidden=active&&!demo
  text("helpTitle",t(active?"also":"ready"))
  text("helpText",active?"":t(offline?"localHelp":"cloudHelp"))
  el("examples").replaceChildren()
  if (demo) {
    example("search",t("find")+(note||t("note")),()=>local(t("find")+"#2"))
    example("pencil",t("type")+t("sample"),()=>local(t("type")+t("sample")))
    if (!active) example("cursor",t("click")+t(saved?"saved":"saveTrip"),demoPlan)
    example("globe",t("website"),()=>void api.site())
  } else if (!frame) {
    example("window",t("choose"),openPicker)
    example("compass",t("demo"),()=>choose(demoId))
  } else if (offline) {
    if (frame.labels.length) example("search",t("find")+"#1",()=>local(t("find")+"#1"))
    example("scroll",t("down"),()=>local(t("down")))
    example("pencil",t("type")+"…",()=>{ command.value=t("type");command.focus() })
  } else {
    for (const key of ["summary","where"]) example("spark",t(key),()=>{ command.value=t(key);command.focus() })
  }
}

function present(next:Plan,request:string) {
  plan=next
  notice()
  text("conversation",request)
  el("plan").hidden=false
  text("kind",t(next.kind==="answer"?mode()==="local"?"multiple":"answer":"plan"))
  const label="label" in next ? labels().find(b=>b.id===next.label)?.text : ""
  const headline=next.kind==="answer"?"":next.kind==="type"?t("type")+"“"+next.text+"”":
    next.kind==="scroll"?t(next.direction):t(next.kind)+(label||t("at"))
  text("headline",headline)
  const details=next.kind==="answer"?next.message:
    [next.message,t(isDemo()?"readyDemo":next.kind==="type"?"sensitive":"readyReal")].filter(Boolean).join("\n")
  text("detail",details)
  el("detail").classList.toggle("answer",next.kind==="answer")
  el("actions").hidden=next.kind==="answer"
  text("confirm",t(isDemo()?"runDemo":next.kind==="point"?"show":"confirm"))
  q(".response").scrollTop=0
  draw()
  help()
}

function local(instruction:string) {
  select("mode").value="local"
  command.value=instruction
  submit()
}
function demoPlan() { local(t("click")+t(saved?"saved":"saveTrip")) }
function demoIntent(instruction:string):Intent {
  const result=localIntent(instruction,demoLabels,settings.language)
  if (result.kind==="scroll") throw new Issue("noMatch")
  return result
}

function submit() {
  if (running) return
  const instruction=command.value.trim()
  if (!instruction) {command.focus();return}
  clearPlan()
  if (isDemo()) {
    try {
      present({...demoIntent(instruction),ticket:demoId},instruction)
      command.value=""
    } catch(err) {
      help()
      notice(t("problem"),errorMessage(err),true)
    }
  } else if (frame) {
    if (mode()==="local") requestPlan(instruction)
    else review(instruction)
  }
}
function requestPlan(instruction:string) {
  if (!frame) return
  const query={token:frame.token,instruction,sharing:mode(),omit:Array.from(excluded)}
  void work(mode()==="local"?"reading":"thinking",()=>api.plan(query),result=>{
    present(result,instruction)
    command.value=""
  })
}

function execute() {
  if (!plan || running) return
  if (isDemo()) {
    if (plan.kind==="click" && plan.label===1) saved=!saved
    if (plan.kind==="type") note=plan.text
    const edit=plan.kind==="click" && plan.label===2
    const point=plan.kind==="point"
    clearPlan()
    renderTrip()
    draw()
    help()
    if (edit) {command.value=t("type"); command.focus()}
    if (point) {
      el("pointer").hidden=false
      const old=revision
      window.setTimeout(()=>{if (old===revision && !plan) el("pointer").hidden=true},2200)
    }
    notice(t("doneDemo"),t("tryReal"))
    return
  }
  const {ticket}=plan
  const previousMode=mode()
  clearPlan()
  frame=undefined
  excluded.clear()
  renderSource()
  const id=current
  const request=revision+1
  void work("acting",async():Promise<Reply<Snapshot|null>>=>{
    const result=await api.execute(ticket)
    if (!result.ok) return result
    await new Promise(resolve=>setTimeout(resolve,520))
    if (revision!==request) return {ok:false,error:"cancelled"}
    q("#busy span").textContent=t("reading")
    const refreshed=await api.capture(id)
    // A click may close a window or start a slow page load. Never retry the action.
    return {ok:true,value:refreshed.ok?refreshed.value:null}
  },result=>{
    if (result) {
      frame=result
      renderSource()
      select("mode").value=previousMode
      help()
      notice(t("done"),t("updated"))
      requestAnimationFrame(()=>command.focus())
    } else {
      notice(t("done"),t("refreshHint"))
      el("examples").replaceChildren()
      example("refresh",t("refresh"),()=>choose(current))
      example("window",t("another"),openPicker)
    }
  })
}

function showTargets() {
  const root=el("windows")
  root.replaceChildren()
  const term=input("filter").value.toLocaleLowerCase()
  for (const item of [...targets,{id:"new-site",name:t("website")},{id:demoId,name:t("board")+" · "+t("demo")}]) {
    if (!item.name.toLocaleLowerCase().includes(term)) continue
    const b=document.createElement("button")
    const span=document.createElement("span")
    span.textContent=item.name
    b.title=item.name
    b.append(icon(item.id===demoId?"compass":item.id==="new-site"?"globe":"window"),span)
    b.onclick=()=>{dialog("picker").close();if(item.id==="new-site")void api.site();else choose(item.id)}
    root.append(b)
  }
  if (!root.childElementCount) root.textContent=t("noWindows")
}
function openPicker() {
  clearPlan()
  help()
  void work("waiting",()=>api.targets(),items=>{
    targets=items
    input("filter").value=""
    showTargets()
    dialog("picker").showModal()
    input("filter").focus()
  })
}

function choose(id:string) {
  const sharing=current===id?mode():"local"
  current=id
  clearPlan()
  frame=undefined
  showBoxes=false
  excluded.clear()
  command.value=""
  if (isDemo()) {
    saved=false
    note=""
    void api.cancel(true)
    renderSource()
    demoPlan()
  } else {
    renderSource()
    void work("reading",()=>api.capture(id),result=>{
      frame=result
      renderSource()
      select("mode").value=sharing
      help()
    })
  }
}

function updateCount() {
  text("count",`${labels().length-excluded.size} / ${labels().length} ${t("rows")}`)
}
function review(instruction="") {
  const image=!!instruction && mode()==="image"
  if (image && excluded.size) { notice(t("problem"),t("hidden"),true);return }
  text("reviewTitle",t(instruction?"preview":"inspect"))
  text("explain",t(image?"imageHint":instruction?"textHint":"inspectHint"))
  text("summary",instruction?profile().endpoint+"\n"+profile().model+" · "+instruction:"")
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
    check.onchange=()=>{ if (check.checked) excluded.delete(b.id);else excluded.add(b.id);updateCount() }
    const id=document.createElement("b")
    id.textContent="#"+b.id
    row.append(check,id,b.text)
    el("records").append(row)
  }
  el("toggleRow").hidden=image||isDemo()
  button("approve").hidden=!instruction
  bind("approve",()=>{ dialog("review").close(); requestPlan(instruction) })
  updateCount()
  dialog("review").showModal()
}
function setChecked(checked:boolean) {
  for(const child of document.querySelectorAll<HTMLInputElement>("#records input")) {
    if(child.checked!==checked) child.click()
  }
}
function form(reset=false) {
  const id=select("provider").value
  const defaults=settings.providers.find(p=>p.id===id)!
  const source=(!reset && settings.profiles.find(p=>p.id===id))||defaults
  input("model").value=source.model
  input("url").value=source.endpoint
  input("key").value=""
  button("forget").hidden=!settings.saved.includes(id)
  input("key").placeholder=t(settings.saved.includes(id)?"savedKey":defaults.local?"optional":"noStored")
  text("configMessage","")
}
function preferences() {
  select("provider").value=settings.active
  form()
  dialog("preferences").showModal()
}

async function save(test=false,forget=false) {
  const profile={id:select("provider").value,model:input("model").value.trim(),endpoint:input("url").value.trim()}
  for(const control of document.querySelectorAll<HTMLInputElement>("#preferences input,#preferences select,#preferences button:not(.close)"))
    control.disabled=true
  el("configMessage").classList.remove("error")
  try {
    settings=value(await api.save(profile,input("key").value,settings.language,forget))
    clearPlan()
    translate()
    form()
    if (test) {
      text("configMessage",t("testHint"))
      value(await api.test())
      text("configMessage",t("connected"))
    } else if (!forget) {
      dialog("preferences").close()
      notice(t("savedSettings"),settings.active==="custom"?profile.model:provider().name)
    }
  } catch(err) {
    el("configMessage").classList.add("error")
    text("configMessage",errorMessage(err))
  } finally {
    for(const control of document.querySelectorAll<HTMLInputElement>("#preferences input,#preferences select,#preferences button:not(.close)"))
      control.disabled=false
  }
}

async function start() {
  settings=value(await api.settings())
  translate()
  demoPlan()
  api.onEvent(event=>{
    if (event==="focus" && !document.querySelector("dialog[open]")) command.focus()
    if (event==="browser" && !running && !document.querySelector("dialog[open]")) choose("browser")
  })
  bind("site",()=>void api.site())
  bind("existing",openPicker)
  bind("source",openPicker)
  el("shot").onclick=event=>{
    if (!frame || running) return
    const box=el("shot").getBoundingClientRect()
    const x=(event.clientX-box.left)/box.width,y=(event.clientY-box.top)/box.height
    const token=frame.token
    clearPlan()
    select("mode").value="local"
    command.value=""
    void work("reading",()=>api.selectPoint(token,x,y),step=>present(step,t("marked")))
  }
  bind("choose",openPicker)
  bind("refresh",()=>choose(current))
  bind("clear",()=>{
    current=""
    clearPlan()
    frame=undefined
    targets=[]
    command.value=""
    excluded.clear()
    void api.cancel(true)
    renderSource()
  })
  bind("labels",()=>{showBoxes=!showBoxes;draw()})
  bind("inspect",()=>review())
  bind("confirm",execute)
  bind("cancel",stop)
  bind("stop",stop)
  bind("pin",async()=>{
    const on=el("pin").getAttribute("aria-pressed")!=="true"
    if ((await api.pin(on)).ok) el("pin").setAttribute("aria-pressed",String(on))
  })
  bind("language",async()=>{
    const {id,model,endpoint}=profile()
    const result=await api.save({id,model,endpoint},"",settings.language==="zh"?"en":"zh",false)
    if (!result.ok) { notice(t("problem"),errorMessage(new Issue(result.error)),true); return }
    settings=result.value
    clearPlan()
    translate()
    if (isDemo()) demoPlan()
  })
  bind("settings",preferences)
  bind("configure",preferences)
  bind("save",()=>void save())
  bind("test",()=>void save(true))
  bind("forget",()=>void save(false,true))
  bind("reset",()=>form(true))
  bind("all",()=>setChecked(true))
  bind("none",()=>setChecked(false))
  bind("mic",()=>{
    clearPlan()
    help()
    void work("listening",()=>api.listen(settings.language),result=>{
      command.value=result.slice(0,500)
      requestAnimationFrame(()=>command.focus())
    })
  })
  select("provider").onchange=()=>form()
  input("filter").oninput=showTargets
  select("mode").onchange=()=>{ clearPlan(); help();void api.cancel(false) }
  for(const close of document.querySelectorAll<HTMLButtonElement>(".close")) close.onclick=()=>close.closest("dialog")!.close()
  dialog("preferences").onclose=()=>{ input("key").value=""; void api.cancel(false);clearPlan();help() }
  dialog("review").onclose=()=>{
    el("records").replaceChildren()
    el("imageReview").removeAttribute("src")
    text("summary","")
  }
  dialog("picker").onclose=()=>{el("windows").replaceChildren(); targets=[]}
  el("composer").onsubmit=event=>{event.preventDefault();submit()}
  command.oninput=()=>{ if(plan) {clearPlan();help();void api.cancel(false)} }
  command.onkeydown=event=>{ if(event.key==="Enter" && !event.isComposing){event.preventDefault();submit()} }
  document.addEventListener("keydown",event=>{
    if(event.key==="Escape" && !document.querySelector("dialog[open]")) stop()
  })
  new ResizeObserver(()=>{renderTrip();draw()}).observe(el("stage"))
}
void start()
