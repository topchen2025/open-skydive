import { app, BrowserWindow, dialog, globalShortcut, ipcMain, Menu, session } from "electron"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { Session } from "../core/session"
import { Issue } from "../core/intent"
import { complete } from "../core/providers"
import type { API } from "../core/types"
import { Desktop, closeOCR } from "./driver"
import { Site, siteId } from "./site"
import { Config } from "./config"

const page = path.resolve(__dirname,"../ui/index.html")
const driver = new Desktop()
let site:Site
const workspace = new Session({
  capture:(id,signal)=>(id===siteId?site:driver).capture(id,signal),
  act:(frame,action,signal)=>(frame.target.id===siteId?site:driver).act(frame,action,signal)
})
let win: BrowserWindow
let config: Config

function register<K extends Exclude<keyof API,"onEvent">>(key:K, fn:(...args:Parameters<API[K]>)=>unknown) {
  ipcMain.handle(key,async(event,...args)=>{
    if (event.senderFrame!==win.webContents.mainFrame || event.senderFrame.url!==pathToFileURL(page).href)
      return {ok:false,error:"blocked"}
    try { return {ok:true,value:await fn(...args as Parameters<API[K]>)} }
    catch (e) {
      return {ok:false,error:e instanceof Issue ? e.message :
        e instanceof Error && e.name==="AbortError" ? "cancelled" : "unknown"}
    }
  })
}

function handlers() {
  register("settings",()=>config.read())
  register("save",(...args)=>{
    workspace.cancel()
    return config.save(...args)
  })
  register("test",async()=>{
    const signal=workspace.cancel()
    const result=await complete(config.current,config.secret,
      {system:"Connection check. Reply OK.",user:"OK"},signal)
    return result ? config.current.name : ""
  })
  register("site",()=>site.open())
  register("targets",async()=>{
    const items=await driver.targets(workspace.cancel())
    return site.target?[site.target,...items]:items
  })
  register("capture",id=>workspace.capture(id))
  register("listen",language=>driver.listen(language,workspace.cancel()))
  register("selectPoint",(...args)=>workspace.selectPoint(...args))
  register("plan",query=>workspace.plan(query,config.language,
    (prompt,signal)=>complete(config.current,config.secret,prompt,signal)))
  register("execute",async ticket=>{
    const pinned=win.isAlwaysOnTop()
    if (pinned) win.setAlwaysOnTop(false)
    try { await workspace.execute(ticket) }
    finally { if (pinned && !win.isDestroyed()) win.setAlwaysOnTop(true) }
  })
  register("cancel",clear=>{ workspace.cancel(clear) })
  register("pin",on=>win.setAlwaysOnTop(on===true))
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
    width:1160,height:764,minWidth:900,minHeight:644,show:false,
    title:"Open Skydive",backgroundColor:"#f8f9fc",
    ...(mac?{titleBarStyle:"hiddenInset" as const,trafficLightPosition:{x:20,y:22}}:{}),
    webPreferences:{
      preload:path.join(__dirname,"preload.js"),sandbox:true,nodeIntegration:false,
      contextIsolation:true,webSecurity:true,webviewTag:false,spellcheck:false,devTools:!app.isPackaged
    }
  })
  win.webContents.setWindowOpenHandler(()=>({action:"deny"}))
  win.webContents.on("will-navigate",e=>e.preventDefault())
  win.webContents.on("render-process-gone",()=>workspace.cancel(true))
  win.once("ready-to-show",()=>win.show())
  win.once("close",()=>{workspace.cancel(true);site.close()})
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
    if (globalShortcut.register("CommandOrControl+Shift+Space",show))
      config.shortcut=process.platform==="darwin" ? "⇧ ⌘ Space" : "Ctrl Shift Space"
    site=new Site(()=>{show();win.webContents.send("event","browser")},()=>config.language)
    handlers()
    create()
  }).catch(()=>{
    dialog.showErrorBox("Open Skydive","Could not start. Check your local settings file.\n无法启动，请检查本地设置文件。\n"+
      path.join(app.getPath("userData"),"profiles.json"))
    app.quit()
  })
}
