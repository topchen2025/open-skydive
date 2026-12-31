import { Issue } from "../core/intent"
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
    select("pace").value=reset?"1350":String(cfg.pace)
    select("speechMode").value=reset?"dictate":cfg.voice
    select("theme").value=reset?"system":cfg.theme
    input("instructions").value=reset?"":cfg.instructions
  }
  async function customize() {
    const controls:Controls={
      key:select("wakeKey").value as Controls["key"],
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
    const profile={id:select("provider").value,model:input("model").value.trim(),endpoint:input("url").value.trim()}
    for(const control of document.querySelectorAll<HTMLInputElement>("#preferences input,#preferences select,#preferences button:not(.close)"))
      control.disabled=true
    el("configMessage").classList.remove("error")
    try {
      settings=value(await api.save(profile,input("key").value,settings.language,forget))
      ui.changed(settings)
      form()
      if (test) {
        text("configMessage",t("testHint"))
        value(await api.test())
        text("configMessage",t("connected"))
      } else if (!forget) {
        dialog("preferences").close()
        ui.saved(settings.active==="custom"?profile.model:settings.providers.find(p=>p.id===settings.active)!.name)
      }
    } catch(err) {
      el("configMessage").classList.add("error")
      text("configMessage",errorMessage(err))
    } finally {
      for(const control of document.querySelectorAll<HTMLInputElement>("#preferences input,#preferences select,#preferences button:not(.close)"))
        control.disabled=false
    }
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
    input("key").value=""
    input("instructions").value=""
    void api.cancel(false)
    ui.closed()
  }
}
