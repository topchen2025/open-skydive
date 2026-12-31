import { Issue } from "../core/intent"
import { icon } from "./icons"
import type { API, Controls, Settings } from "../core/types"
import { bind, button, dialog, el, input, select, text, value } from "./dom"

type PreferencesView = {
  get():Settings
  t(key:string):string
  errorMessage(error:unknown):string
  before():void
  changed(next:Settings):void
  saved(name:string):void
  closed():void
}

export function setupPreferences(api:API,ui:PreferencesView) {
  let settings=ui.get()
  const {t,errorMessage}=ui

  let pending=0
  let available:string[]=[]
  function lock(locked:boolean) {
    for(const control of document.querySelectorAll<HTMLInputElement>("#preferences input,#preferences select,#preferences button:not(.close)"))
      control.disabled=locked
  }

  function showModels() {
    const query=input("searchModels").value.toLowerCase().trim()
    const rows=available.filter(id=>id.toLowerCase().includes(query))
    const list=el("modelRows")
    list.replaceChildren()
    list.scrollTop=0
    text("modelCount",rows.length+" / "+available.length)
    if (!rows.length) list.textContent=t("noMatchingModel")
    for (const name of rows) {
      const item=document.createElement("button")
      const label=document.createElement("span")
      label.textContent=name
      item.append(label)
      if (name===input("model").value) {
        item.append(icon("check"))
        item.setAttribute("aria-current","true")
      }
      item.onclick=()=>{
        input("model").value=name
        dialog("modelPicker").close()
        input("model").focus()
      }
      list.append(item)
    }
  }

  async function browse() {
    const ticket=++pending
    const id=select("provider").value
    const endpoint=input("url").value.trim()
    lock(true)
    el("configMessage").classList.remove("error")
    text("configMessage",t("gettingModels"))
    try {
      const result=await api.listModels(id,endpoint,input("key").value)
      if (ticket!==pending) return
      available=value(result)
      text("configMessage","")
      text("modelSource",settings.providers.find(p=>p.id===id)!.name)
      const search=input("searchModels")
      search.value=""
      search.placeholder=t("searchModels")
      showModels()
      dialog("modelPicker").showModal()
      // Keep the search field still as the user narrows the results.
      const list=el("modelRows")
      list.style.height=list.offsetHeight+"px"
      search.focus()
    } catch (err) {
      if (ticket!==pending) return
      el("configMessage").classList.add("error")
      text("configMessage",err instanceof Issue && ["modelError","badResponse"].includes(err.message)
        ?t("noModels"):errorMessage(err))
    } finally {
      if (ticket===pending) lock(false)
    }
  }

  function form(reset=false) {
    el("configMessage").classList.remove("error")
    const id=select("provider").value
    const defaults=settings.providers.find(p=>p.id===id)!
    const source=(!reset && settings.profiles.find(p=>p.id===id))||defaults
    input("model").value=source.model
    input("url").value=source.endpoint
    input("key").value=""
    button("forget").hidden=!settings.saved.includes(id)
    const saved=settings.profiles.find(p=>p.id===id)
    const known=settings.saved.includes(id) && saved?.endpoint===source.endpoint
    input("key").placeholder=t(known?"savedKey":defaults.local?"optional":"noStored")
    text("configMessage","")
  }
  function tab(controls:boolean) {
    el("controlsTab").setAttribute("aria-pressed",String(controls))
    el("modelsTab").setAttribute("aria-pressed",String(!controls))
    el("modelsPane").hidden=controls
    el("controlsPane").hidden=!controls
    el("test").hidden=el("save").hidden=controls
    el("apply").hidden=!controls
    text("configMessage","")
  }
  function controlForm(reset=false) {
    const cfg=settings.controls
    const prefix=settings.platform==="darwin"?"⇧ ⌘ ":"Ctrl Shift "
    select("wakeKey").replaceChildren(...["Space","K","J"].map(key=>new Option(prefix+key,key)))
    select("wakeKey").value=reset?"Space":cfg.key
    input("refocus").checked=!reset && cfg.refocus
    select("pace").value=reset?"1350":String(cfg.pace)
    select("speechMode").value=reset?"dictate":cfg.voice
    select("theme").value=reset?"system":cfg.theme
    input("instructions").value=reset?"":cfg.instructions
  }
  async function customize() {
    const controls:Controls={
      key:select("wakeKey").value as Controls["key"],
      refocus:input("refocus").checked,
      pace:Number(select("pace").value), voice:select("speechMode").value as Controls["voice"],
      theme:select("theme").value as Controls["theme"],instructions:input("instructions").value.trim()
    }
    const result=await api.customize(controls)
    if (!result.ok) {
      el("configMessage").classList.add("error")
      text("configMessage",errorMessage(new Issue(result.error)))
      return
    }
    settings=result.value
    ui.changed(settings)
    dialog("preferences").close()
  }
  function openPreferences() {
    ui.before()
    settings=ui.get()
    select("provider").value=settings.active
    form()
    tab(false)
    controlForm()
    dialog("preferences").showModal()
  }

  async function save(test=false,forget=false) {
    const ticket=++pending
    const profile={id:select("provider").value,model:input("model").value.trim(),endpoint:input("url").value.trim()}
    lock(true)
    el("configMessage").classList.remove("error")
    try {
      const saved=value(await api.save(profile,input("key").value,settings.language,forget))
      ui.changed(saved)
      if (ticket!==pending) return
      settings=saved
      form()
      if (test) {
        text("configMessage",t("testHint"))
        const result=await api.test()
        if (ticket!==pending) return
        value(result)
        text("configMessage",t("connected"))
      } else if (!forget) {
        dialog("preferences").close()
        ui.saved(settings.active==="custom"?profile.model:settings.providers.find(p=>p.id===settings.active)!.name)
      }
    } catch(err) {
      if (ticket!==pending) return
      el("configMessage").classList.add("error")
      text("configMessage",errorMessage(err))
    } finally {
      if (ticket===pending) lock(false)
    }
  }

  bind("browseModels",()=>void browse())
  input("searchModels").oninput=showModels
  input("searchModels").onkeydown=event=>{
    if (event.isComposing) return
    const first=el("modelRows").querySelector("button")
    if (event.key==="ArrowDown" && first) {
      event.preventDefault()
      first.focus()
    }
    if (event.key==="Enter" && first && !first.nextElementSibling) first.click()
  }
  el("modelRows").onkeydown=event=>{
    if (!(event.target instanceof HTMLButtonElement)) return
    if (event.key!=="ArrowUp" && event.key!=="ArrowDown") return
    event.preventDefault()
    const next=event.key==="ArrowUp"?event.target.previousElementSibling??input("searchModels"):event.target.nextElementSibling
    if (next instanceof HTMLElement) next.focus()
  }
  dialog("modelPicker").onclose=()=>{
    if (dialog("modelPicker").open) return
    el("modelRows").replaceChildren()
    el("modelRows").style.height=""
    available=[]
    input("searchModels").value=""
  }
  input("url").oninput=()=>{
    const id=select("provider").value
    const original=settings.profiles.find(p=>p.id===id)
    const known=settings.saved.includes(id) && original?.endpoint===input("url").value.trim()
    const local=settings.providers.find(p=>p.id===id)?.local
    input("key").value=""
    input("key").placeholder=t(known?"savedKey":local?"optional":"noStored")
    text("configMessage","")
  }
  bind("settings",openPreferences)
  bind("configure",openPreferences)
  bind("save",()=>void save())
  bind("test",()=>void save(true))
  bind("forget",()=>void save(false,true))
  bind("modelsTab",()=>tab(false))
  bind("controlsTab",()=>tab(true))
  bind("apply",()=>void customize())
  bind("reset",()=>el("controlsPane").hidden?form(true):controlForm(true))
  select("provider").onchange=()=>form()
  dialog("preferences").onclose=()=>{
    if (dialog("preferences").open) return
    pending++
    lock(false)
    if (dialog("modelPicker").open) dialog("modelPicker").close()
    input("key").value=""
    input("instructions").value=""
    void api.cancel(false)
    ui.closed()
  }
}
