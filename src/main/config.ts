import { app, safeStorage } from "electron"
import fs from "node:fs"
import path from "node:path"
import { providers, validate } from "../core/providers"
import { Issue, validText } from "../core/intent"
import type { Controls, Language, Profile, Settings } from "../core/types"

const defaults:Controls={key:"Space",refocus:false,pace:1350,instructions:"",voice:"dictate",theme:"system"}
type Store = { controls?:Controls, language:Language, active:string, profiles:Profile[], secrets:Record<string,string> }

export class Config {
  private file = path.join(app.getPath("userData"),"profiles.json")
  private data:Store = {
    language:app.getLocale().startsWith("zh")?"zh":"en",
    active:app.getLocale().startsWith("zh")?"deepseek":"openai",
    profiles:[],secrets:{}
  }
  shortcut = ""
  interrupt = ""

  constructor() {
    if (fs.existsSync(this.file)) {
      const saved = JSON.parse(fs.readFileSync(this.file,"utf8"))
      if (!Array.isArray(saved.profiles) || !saved.secrets || !providers.some(p=>p.id===saved.active))
        throw new Issue("settings")
      this.data = saved
    }
  }

  get current() {
    const id = this.data.active
    return validate(this.data.profiles.find(p=>p.id===id) ?? providers.find(p=>p.id===id)!)
  }

  get controls() { return {...defaults,...this.data.controls} }

  private store(next:Store) {
    fs.writeFileSync(this.file+".tmp",JSON.stringify(next),{mode:0o600})
    fs.renameSync(this.file+".tmp",this.file)
    this.data=next
    return this.read()
  }

  customize(options:Controls, activate:(key:Controls["key"])=>void) {
    const {key,pace,instructions,voice,theme,refocus}=options
    if (typeof refocus!=="boolean" || !["Space","K","J"].includes(key) || ![750,1350,2400].includes(pace) ||
        !["dictate","session"].includes(voice) || !["light","dark","system"].includes(theme) ||
        (instructions!=="" && !validText(instructions))) throw new Issue("badProfile")
    const previous=this.controls.key
    if (key!==previous || this.shortcut) activate(key)
    try { return this.store({...this.data,controls:{key,pace,instructions,voice,theme,refocus}}) }
    catch (err) { if (key!==previous) activate(previous);throw err }
  }

  get language() { return this.data.language }

  get secret() { return this.secretFor(this.current) }

  secretFor(profile:Profile) {
    const stored=this.data.profiles.find(item=>item.id===profile.id)
    if (!stored || stored.endpoint!==profile.endpoint) return ""
    const key = this.data.secrets[profile.id]
    if (!key) return ""
    try { return safeStorage.decryptString(Buffer.from(key,"base64")) }
    catch { throw new Issue("storage") }
  }

  read():Settings {
    return {
      controls:this.controls,language:this.language, active:this.data.active, providers, profiles:this.data.profiles,
      saved:Object.keys(this.data.secrets), shortcut:this.shortcut, interrupt:this.interrupt,
      platform:process.platform, version:app.getVersion()
    }
  }

  save(input:Profile, secret:string, language:Language, forget:boolean) {
    const {id,model,endpoint} = validate(input)
    if (!["zh","en"].includes(language) || typeof secret!=="string" ||
        secret.length>4096 || /[\r\n]/.test(secret)) throw new Issue("badProfile")
    const secrets = {...this.data.secrets}
    const previous = this.data.profiles.find(p=>p.id===id)
    // Changing the URL can never silently forward an existing key.
    if (forget || previous?.endpoint!==endpoint) delete secrets[id]
    if (secret.trim() && !forget) {
      try {
        if (!safeStorage.isEncryptionAvailable()) throw new Issue("storage")
        secrets[id] = safeStorage.encryptString(secret.trim()).toString("base64")
      } catch { throw new Issue("storage") }
    }
    const next:Store = {
      controls:this.controls,language, active:id, secrets,
      profiles:[...this.data.profiles.filter(p=>p.id!==id),{id,model,endpoint}]
    }
    return this.store(next)
  }
}
