import { app, BrowserWindow, dialog, globalShortcut, ipcMain, Menu, nativeTheme, session, shell } from "electron"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { Session } from "../core/session"
import { Issue } from "../core/intent"
import { complete, listModels, validate } from "../core/providers"
import { talk } from "../core/talk"
import type { API, Box, Controls } from "../core/types"
import { Desktop, closeOCR } from "./driver"
import { Site, siteId } from "./site"
import { Config } from "./config"
import { WindowTools } from "./window-tools"

const page = path.resolve(__dirname,"../ui/index.html")
const driver = new Desktop()
let site:Site
const workspace = new Session({
  capture:(id,signal)=>(id===siteId?site:driver).capture(id,signal),
  act:(frame,action,signal,field,quiet)=>(frame.target.id===siteId?site:driver).act(frame,action,signal,field,quiet)
})
let win: BrowserWindow
let config: Config
let layout: WindowTools
let voice=new AbortController()
let wakeKey=""
let handsFree=false

function activate(key:Controls["key"]) {
  const combo="CommandOrControl+Shift+"+key
  if (combo===wakeKey) return
  if (!globalShortcut.register(combo,()=>{
    show()
    if (win && !win.isDestroyed()) win.webContents.send("event","quick")
  })) throw new Issue("hotkey")
  if (wakeKey) globalShortcut.unregister(wakeKey)
  wakeKey=combo
  config.shortcut=(process.platform==="darwin"?"⇧ ⌘ ":"Ctrl Shift ")+key
}

function mute() {
  handsFree=false
  voice.abort()
  voice=new AbortController()
}

function interrupt() {
  if (!win || win.isDestroyed()) return
  mute()
  layout.dismiss()
  layout.disarm()
  workspace.cancel()
  win.webContents.send("event","stop")
}

// Listen for a double Escape only during work. The native observer is shared
// across adjacent steps and leaves Escape available to the foreground app.
const interruptible=new Set(["watch","talk","listen","plan","execute","observe","capture","nextStep","test","listModels","targets","annotate"])
let escape:AbortController|undefined,active=0,release:NodeJS.Timeout|undefined
let stopReady=Promise.resolve(false)
function watchStop() {
  active++
  clearTimeout(release)
  if (!escape) {
    const watch=new AbortController()
    escape=watch
    stopReady=new Promise(resolve=>{
      // The first OS launch of a helper can take longer than a countdown.
      const timer=setTimeout(()=>watch.abort(),5000)
      const ready=()=>{ clearTimeout(timer); resolve(true) }
      void driver.escape(watch.signal,interrupt,ready).catch(()=>{}).finally(()=>{
        clearTimeout(timer)
        resolve(false)
        if (escape!==watch) return
        escape=undefined
        if (handsFree) interrupt()
      })
    })
  }
  return ()=>{
    if (--active===0) release=setTimeout(()=>{
      escape?.abort()
      escape=undefined
    },1200).unref()
  }
}

async function quiet(target:string,signal:AbortSignal) {
  const elapsed=layout.timeSinceAction
  if (elapsed===undefined || win.isMinimized() || !await driver.quiet(target,elapsed,signal)) return false
  signal.throwIfAborted()
  return layout.timeSinceAction!==undefined && win.isVisible() && !win.isMinimized()
}

async function perform(ticket:string,field?:Box,automatic=false,more=false) {
  layout.dismiss()
  const pinned=win.isAlwaysOnTop()
  if (pinned) win.setAlwaysOnTop(false)
  try {
    await workspace.execute(ticket,field,automatic?quiet:undefined)
    if (more || config.controls.refocus) layout.afterAction()
    else layout.disarm()
  } finally { if (pinned && !win.isDestroyed()) win.setAlwaysOnTop(true) }
}

function register<K extends Exclude<keyof API,"onEvent"|"onFrame"|"onTalk">>(key:K, fn:(...args:Parameters<API[K]>)=>unknown) {
  ipcMain.handle(key,async(event,...args)=>{
    if (event.senderFrame!==win.webContents.mainFrame || event.senderFrame.url!==pathToFileURL(page).href)
      return {ok:false,error:"blocked"}
    if (handsFree && !["compact","compactSize","windowAction","settings","pin"].includes(key)) mute()
    const done=interruptible.has(key)?watchStop():undefined
    try {
      const watch=escape
      const auto=key==="talk" || key==="execute" && args[1]===true || key==="nextStep" && args[1]!==0
      if (auto) {
        const signal=workspace.signal
        if (!await stopReady || !watch || watch.signal.aborted || watch!==escape) throw new Issue("stopUnavailable")
        signal.throwIfAborted()
      }
      const value=await fn(...args as Parameters<API[K]>)
      // Let a cold start overlap capture. Manual use still works if the
      // second shortcut is unavailable.
      if (key==="capture" && watch===escape) await stopReady
      return {ok:true,value}
    }
    catch (e) {
      return {ok:false,error:e instanceof Issue ? e.message :
        e instanceof Error && e.name==="AbortError" ? "cancelled" : "unknown"}
    } finally { done?.() }
  })
}

function handlers() {
  register("settings",()=>config.read())
  register("save",(...args)=>{
    workspace.cancel()
    return config.save(...args)
  })
  register("customize",options=>{
    workspace.cancel()
    const result=config.customize(options,activate)
    nativeTheme.themeSource=result.controls.theme
    return result
  })
  register("listModels",(id,endpoint,secret)=>{
    if (typeof secret!=="string" || secret.length>4096 || /[\r\n]/.test(secret)) throw new Issue("badProfile")
    const profile=validate({id,endpoint,model:"list"})
    return listModels(profile,secret.trim()||config.secretFor(profile),workspace.cancel())
  })
  register("test",async()=>{
    const signal=workspace.cancel()
    const result=await complete(config.current,config.secret,
      {system:"Connection check. Reply OK.",user:"OK"},signal)
    return result ? config.current.name : ""
  })
  register("site",()=>site.open())
  register("openPrivacy",pane=>{
    if (process.platform!=="darwin" || (pane!=="screen" && pane!=="control")) throw new Issue("blocked")
    const section=pane==="screen"?"Privacy_ScreenCapture":"Privacy_Accessibility"
    return shell.openExternal("x-apple.systempreferences:com.apple.settings.PrivacySecurity.extension?"+section)
  })
  register("targets",async()=>{
    const items=await driver.targets(workspace.cancel())
    return site.target?[site.target,...items]:items
  })
  register("capture",async(id,activateName)=>{
    layout.dismiss()
    if (activateName!==undefined) {
      const signal=workspace.cancel(true)
      if (id===siteId) {
        if (!site.target || site.target.name!==activateName) throw new Issue("refresh")
        site.placement()
      } else await driver.activate(id,activateName,signal)
      signal.throwIfAborted()
      layout.afterAction()
    }
    const frame=await workspace.capture(id)
    if (activateName!==undefined && frame.target.name!==activateName) {
      workspace.cancel(true)
      throw new Issue("refresh")
    }
    return frame
  })
  register("watch",async token=>{
    if (!win.isVisible() || win.isMinimized()) throw new Issue("refresh")
    const {id,signal}=workspace.startWatch(token)
    const stop=()=>{ if (!signal.aborted) workspace.cancel() }
    const send=(image:string)=>{
      if (!signal.aborted && !win.isDestroyed()) win.webContents.send("preview",token,image)
    }
    win.once("minimize",stop)
    win.once("hide",stop)
    win.once("unresponsive",stop)
    try {
      if (id===siteId) await site.watch(signal,send)
      else await driver.watch(id,signal,send)
    } catch (err) {
      if (!signal.aborted) throw err
    } finally {
      win.off("minimize",stop)
      win.off("hide",stop)
      win.off("unresponsive",stop)
    }
  })
  register("observe",token=>workspace.observe(token))
  register("compact",on=>layout.compact(on===true))
  register("compactSize",height=>layout.resize(height))
  register("windowAction",action=>{
    if (action==="minimize") win.minimize()
    else if (action==="maximize" && !layout.floating) {
      if (win.isMaximized()) win.unmaximize()
      else win.maximize()
    } else if (action==="close") win.close()
  })
  register("nextStep",async(token,ms)=>{
    const target=workspace.current(token).target.id
    const signal=workspace.signal
    if (ms!==0 && !await layout.countdown(ms,signal)) return false
    if (!await quiet(target,signal)) return false
    // A fresh step that requires the user should not hide behind the target.
    // Keep the target in front while an explicitly approved sequence runs.
    if (ms===0) { layout.disarm(); show() }
    return true
  })
  register("annotate",(token,ticket)=>{
    if (token==="demo" && !ticket) return layout.annotate(async()=>win.getContentBounds(),config.language)
    const frame=workspace.current(token)
    const point=ticket ? workspace.marker(ticket) : undefined
    const id=frame.target.id
    return layout.annotate(async signal=>id===siteId?site.placement():driver.placement(id,frame.stamp,signal),
      config.language,point)
  })
  register("talk",async(token,id)=>{
    if (typeof id!=="string" || !id || id.length>60 || win.isMinimized() || !win.isVisible() || !config.interrupt)
      throw new Issue("noControl")
    const target=workspace.current(token).target.id
    mute()
    handsFree=true
    const signal=voice.signal
    workspace.cancel()
    layout.dismiss()
    const close=()=>{ if (!signal.aborted) mute() }
    win.once("minimize",close)
    win.once("hide",close)
    win.once("unresponsive",close)
    try {
      return await talk({
        session:workspace,target,language:config.language,signal,
        listen:(stop,heard)=>driver.talk(config.language,stop,heard),
        watch:(stop,firstFrame)=>{
          const send=(image:string)=>{
            if (stop.aborted || win.isDestroyed()) return
            win.webContents.send("preview",id,image)
            firstFrame()
          }
          return target===siteId?site.watch(stop,send):driver.watch(target,stop,send)
        },
        update:event=>{ if (!signal.aborted && !win.isDestroyed()) win.webContents.send("talk-update",id,event) },
        ready:()=>layout.afterAction(),
        quiet:async stop=>await layout.countdown(config.controls.pace,stop) && quiet(target,stop),
        perform:async(ticket,field)=>{
          await perform(ticket,field,true,true)
          if (config.controls.refocus && !signal.aborted && await quiet(target,signal)) show()
        }
      })
    } finally {
      win.off("minimize",close)
      win.off("hide",close)
      win.off("unresponsive",close)
      if (!signal.aborted) mute()
    }
  })
  register("mute",mute)
  register("listen",language=>{
    mute()
    const signal=voice.signal
    return driver.listen(language,signal,text=>{
      if (!signal.aborted && !win.isDestroyed()) win.webContents.send("event","transcript",text)
    })
  })
  register("selectPoint",(...args)=>workspace.selectPoint(...args))
  register("plan",query=>{
    if (query?.follow) {
      const {id,model,endpoint,local}=config.current
      const approved=query.follow
      if (!local || approved.id!==id || approved.model!==model || approved.endpoint!==endpoint ||
          !query.completed?.length || query.omit?.length || win.isMinimized() || !win.isVisible())
        throw new Issue("blocked")
    }
    return workspace.plan(query,config.language,(prompt,signal)=>complete(config.current,config.secret,prompt,signal))
  })
  register("execute",(ticket,automatic,more)=>perform(ticket,undefined,automatic===true,more===true))
  register("cancel",clear=>{ layout.disarm(); layout.dismiss(); workspace.cancel(clear) })
  register("pin",on=>{ if (!layout.floating) win.setAlwaysOnTop(on===true) })
}

function show() {
  if (!win || win.isDestroyed()) return
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
  win.webContents.send("event","focus")
}

function create() {
  const mac=process.platform==="darwin"
  win=new BrowserWindow({
    width:1160,height:764,minWidth:840,minHeight:600,show:false,
    title:"Open Skydive",backgroundColor:nativeTheme.shouldUseDarkColors?"#232321":"#edede9",
    ...(mac?{titleBarStyle:"hiddenInset" as const,trafficLightPosition:{x:20,y:22}}:{titleBarStyle:"hidden" as const}),
    webPreferences:{
      preload:path.join(__dirname,"preload.js"),sandbox:true,nodeIntegration:false,
      contextIsolation:true,webSecurity:true,webviewTag:false,spellcheck:false,devTools:!app.isPackaged
    }
  })
  layout=new WindowTools(win)
  win.webContents.setWindowOpenHandler(()=>({action:"deny"}))
  win.webContents.on("will-navigate",e=>e.preventDefault())
  win.webContents.on("render-process-gone",()=>{mute();layout.dismiss();workspace.cancel(true)})
  win.once("ready-to-show",()=>win.show())
  win.once("close",()=>{mute();escape?.abort();layout.disarm();layout.dismiss();workspace.cancel(true);site.close()})
  void win.loadFile(page)
}

if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on("second-instance",show)
  app.on("activate",show)
  app.on("window-all-closed",()=>app.quit())
  app.on("will-quit",()=>{ globalShortcut.unregisterAll(); closeOCR() })
  app.whenReady().then(()=>{
    session.defaultSession.setPermissionRequestHandler((_wc,_permission,respond)=>respond(false))
    session.defaultSession.setPermissionCheckHandler(()=>false)
    session.defaultSession.webRequest.onBeforeRequest({urls:["http://*/*","https://*/*"]},(_req,cb)=>cb({cancel:true}))
    if (process.platform==="darwin") Menu.setApplicationMenu(Menu.buildFromTemplate([
      {role:"appMenu"},{role:"editMenu"},{role:"windowMenu"}
    ]))
    else Menu.setApplicationMenu(null)
    config = new Config()
    try { activate(config.controls.key) } catch { config.shortcut="" }
    nativeTheme.themeSource=config.controls.theme
    if (globalShortcut.register("CommandOrControl+Shift+.",interrupt)) config.interrupt=process.platform==="darwin"?"⇧ ⌘ .":"Ctrl Shift ."
    site=new Site(existing=>{show();win.webContents.send("event",existing?"existing":"browser")},()=>config.language)
    handlers()
    create()
  }).catch(()=>{
    dialog.showErrorBox("Open Skydive","Could not start. Check your local settings file.\n无法启动，请检查本地设置文件。\n"+
      path.join(app.getPath("userData"),"profiles.json"))
    app.quit()
  })
}
