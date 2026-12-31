import { BrowserWindow, screen } from "electron"
import path from "node:path"
import { setTimeout as delay } from "node:timers/promises"
import type { Language } from "../core/types"
import { Issue } from "../core/intent"

export class WindowTools {
  private anchor?:Electron.Point
  private actionEnded=0
  private motion?:NodeJS.Timeout
  private full?:Electron.Rectangle
  private pinned=false
  private maximized=false
  private guide?:BrowserWindow
  private controller=new AbortController()
  constructor(private readonly owner:BrowserWindow) {}

  get floating(){ return !!this.full }

  compact(on:boolean) {
    const win=this.owner
    if (this.floating===on) return on
    this.dismiss()
    if (on) {
      if (win.isFullScreen()) throw new Issue("fullScreen")
      this.maximized=win.isMaximized()
      if (this.maximized) win.unmaximize()
      this.full=win.getBounds()
      this.pinned=win.isAlwaysOnTop()
      const {workArea:area}=screen.getDisplayMatching(this.full)
      const width=Math.min(556,area.width),height=102
      win.setMinimumSize(395,102)
      win.setBounds({x:Math.round(area.x+(area.width-width)/2),y:area.y+30,width,height})
      if (process.platform==="darwin") win.setWindowButtonVisibility(false)
      win.setAlwaysOnTop(true,"floating")
    } else if (this.full) {
      win.setAlwaysOnTop(this.pinned)
      win.setMinimumSize(840,600)
      win.setBounds(this.full)
      if (process.platform==="darwin") win.setWindowButtonVisibility(true)
      if (this.maximized) win.maximize()
      this.full=undefined
    }
    return on
  }

  resize(preferred:number) {
    if (!this.floating || !Number.isInteger(preferred)) return
    const bounds=this.owner.getBounds()
    const {workArea:area}=screen.getDisplayMatching(bounds)
    const height=Math.max(102,Math.min(690,area.height,preferred))
    const y=Math.max(area.y,Math.min(bounds.y,area.y+area.height-height))
    if (height!==bounds.height || y!==bounds.y) this.owner.setBounds({...bounds,y,height})
  }

  // Capture the baseline before OCR begins. A user can take over while a
  // page loads, before the renderer gets a chance to begin the countdown.
  disarm() {
    clearInterval(this.motion)
    this.motion=undefined
    this.anchor=undefined
  }

  afterAction() {
    this.disarm()
    this.anchor=screen.getCursorScreenPoint()
    this.actionEnded=performance.now()
    // Latch takeover during OCR, even if the pointer comes back to the start.
    this.motion=setInterval(()=>{
      if (this.timeSinceAction===undefined || performance.now()-this.actionEnded>100000) this.disarm()
    },45).unref()
  }

  get timeSinceAction() {
    if (!this.anchor) return
    const current=screen.getCursorScreenPoint()
    if (Math.hypot(current.x-this.anchor.x,current.y-this.anchor.y)>9) return
    return performance.now()-this.actionEnded
  }

  // Hands on the mouse take precedence over a running sequence.
  async countdown(milliseconds:number,signal:AbortSignal) {
    if (!Number.isFinite(milliseconds) || milliseconds<650 || milliseconds>6000) throw new Issue("badProfile")
    if (!this.anchor) return false
    const until=Date.now()+milliseconds
    while (Date.now()<until) {
      await delay(55,undefined,{signal})
      if (this.timeSinceAction===undefined) return false
    }
    return true
  }

  dismiss() {
    this.controller.abort()
    this.controller=new AbortController()
    if (this.guide && !this.guide.isDestroyed()) this.guide.destroy()
    this.guide=undefined
  }

  async annotate(placement:(signal:AbortSignal)=>Promise<Electron.Rectangle>,
                 language:Language, point?:{x:number,y:number}) {
    this.dismiss()
    const signal=this.controller.signal
    const bounds=await placement(signal)
    signal.throwIfAborted()
    const view=new BrowserWindow({
      ...bounds, frame:false, show:false, transparent:true, hasShadow:false, skipTaskbar:true,
      focusable:!point, movable:false, resizable:false, fullscreenable:false, alwaysOnTop:true,
      webPreferences:{sandbox:true,nodeIntegration:false,contextIsolation:true,devTools:false}
    })
    this.guide=view
    view.removeMenu()
    if (point) view.setIgnoreMouseEvents(true)
    view.webContents.setWindowOpenHandler(()=>({action:"deny"}))
    view.webContents.on("will-navigate",e=>e.preventDefault())
    view.webContents.on("before-input-event",(_event,key)=>{
      if (key.type==="keyDown" && key.key==="Escape") view.close()
    })
    view.once("closed",()=>{
      if (this.guide===view) this.guide=undefined
    })
    await view.loadFile(path.resolve(__dirname,"../ui/annotation.html"),{
      hash:point?[language,point.x,point.y].join(","):language
    })
    signal.throwIfAborted()
    if (view.isDestroyed()) return
    if (point) {
      view.showInactive()
      this.owner.show()
      setTimeout(()=>{ if (!view.isDestroyed()) view.close() },4400).unref()
    } else {
      view.show()
      view.focus()
    }
  }
}
