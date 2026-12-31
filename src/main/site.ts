import { BrowserWindow, ipcMain, session, WebContentsView } from "electron"
import { randomUUID } from "node:crypto"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { Issue, cleanLabels } from "../core/intent"
import type { Driver } from "../core/session"
import type { Language } from "../core/types"
import { unchanged, verifyPage } from "../core/guard"
import { pixels } from "./driver"
import { webAddress } from "../core/address"

const toolbar = path.resolve(__dirname,"../ui/browser.html")
export const siteId = "browser"
const height = 55

// Runs in a separate, unprivileged JavaScript world. Never reads form values,
// cookies, browser storage or scripts. Coordinates are relative to the viewport.
function inspectPage() {
  const width=innerWidth, height=innerHeight
  const fields='input,textarea,select,[contenteditable="true"]'
  const actions='a[href],button,[role="button"],[role="link"],[role="tab"],[role="checkbox"],[role="menuitem"],[role="switch"],summary,'+fields
  const labels=[]
  const active=document.activeElement
  function editable(node:Element|null) {
    if (!(node instanceof HTMLElement) || node.matches(":disabled,[readonly],[aria-disabled=true]")) return false
    const autocomplete=node.getAttribute("autocomplete")||""
    if (/password|one-time-code|cc-|transaction/i.test(autocomplete)) return false
    return node.isContentEditable || node instanceof HTMLTextAreaElement ||
      node instanceof HTMLInputElement && ["text","search","email","url","tel"].includes(node.type)
  }
  const signature=[]
  const candidates=[...Array.from(document.querySelectorAll<HTMLElement>(actions)).slice(0,3500),
    ...Array.from(document.querySelectorAll<HTMLElement>("h1,h2,h3,p,li,td,th,label")).slice(0,2000)
      .filter(n=>!n.closest(actions) && !n.querySelector(actions))]
  for(const el of candidates) {
    if (labels.length>=240) break
    if (el.matches(":disabled,[aria-hidden=true],[aria-disabled=true],input[type=password],input[type=hidden]")) continue
    const rect=el.getBoundingClientRect()
    const left=Math.max(0,rect.left),right=Math.min(width,rect.right)
    const top=Math.max(0,rect.top),bottom=Math.min(height,rect.bottom)
    if (right-left<6 || bottom-top<6) continue
    const hit=document.elementFromPoint((left+right)/2,(top+bottom)/2)
    if (!hit || !el.contains(hit) || !el.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})) continue
    const text=(el.getAttribute("aria-label") || el.getAttribute("placeholder") ||
      (el.matches(fields)?"":el.innerText) || el.title || el.querySelector("img")?.alt ||
      (editable(el) ? "Text field" : "")).trim().replace(/\s+/g," ").slice(0,280)
    if (!text) continue
    labels.push({text,x:left/width,y:top/height,w:(right-left)/width,h:(bottom-top)/height})
    signature.push([el.tagName,el.id,el.getAttribute("role"),el.closest("a")?.href,
      el.getAttribute("type"),el.getAttribute("name"),el.closest("form")?.action,text,
      Math.round(left),Math.round(top),Math.round(right),Math.round(bottom)])
  }
  return {
    labels,editable:editable(active),
    stamp:JSON.stringify({
      page:JSON.stringify([location.href,performance.timeOrigin,scrollX,scrollY,width,height]),
      active:[active?.tagName,active?.id,active?.getAttribute("name")],targets:signature
    })
  }
}

function markPoint(x:number,y:number) {
  const mark=document.createElement("div")
  mark.style.cssText="pointer-events:none;position:fixed;z-index:2147483647;width:50px;height:50px;"+
    "border-radius:50%;border:4px solid #ff6233;box-shadow:0 0 0 3px white;background:#ff663320;"+
    "transform:translate(-50%,-50%);left:"+x*100+"%;top:"+y*100+"%;"
  document.documentElement.appendChild(mark)
  setTimeout(()=>mark.remove(),2200)
}

export class Site implements Driver {
  private frame?:BrowserWindow
  private view?:WebContentsView
  private address = ""
  private ready = false

  constructor(private readonly usePage:()=>void, private readonly language:()=>Language) {
    ipcMain.on("browser-nav",(event,command:string,input:unknown)=>{
      if (!this.frame || event.senderFrame!==this.frame.webContents.mainFrame ||
          event.senderFrame.url!==pathToFileURL(toolbar).href || !this.view) return
      const wc=this.view.webContents
      if(command==="go") this.navigate(input)
      if(command==="back" && wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack()
      if(command==="forward" && wc.navigationHistory.canGoForward()) wc.navigationHistory.goForward()
      if(command==="refresh") wc.reload()
      if(command==="share" && this.ready) this.usePage()
    })
  }

  get target() { return this.ready ? {id:siteId,name:new URL(this.address).hostname} : undefined }

  private update(error=false) {
    if (this.frame && !this.frame.isDestroyed())
      this.frame.webContents.send("browser-state",this.address,this.ready,this.language(),error)
  }

  private navigate(input:unknown) {
    const address=webAddress(input)
    if(!address || !this.view) {this.update(true);return}
    this.ready=false
    this.address=address
    this.update()
    void this.view.webContents.loadURL(address).catch(()=>this.update(true))
  }

  open() {
    if (this.frame) { this.frame.show();this.frame.focus();this.update();return }
    const browser=new BrowserWindow({
      width:1090,height:760,minWidth:640,minHeight:360,title:"Open Skydive · Web",
      webPreferences:{preload:path.join(__dirname,"browser-preload.js"),sandbox:true,contextIsolation:true,nodeIntegration:false}
    })
    this.frame=browser
    browser.webContents.setWindowOpenHandler(()=>({action:"deny"}))
    browser.webContents.on("will-navigate",e=>e.preventDefault())
    const isolated=session.fromPartition("site-"+randomUUID(),{cache:false})
    isolated.setPermissionCheckHandler(()=>false)
    isolated.setPermissionRequestHandler((_wc,_permission,cb)=>cb(false))
    isolated.on("will-download",e=>e.preventDefault())
    const site=new WebContentsView({webPreferences:{
      session:isolated,nodeIntegration:false,contextIsolation:true,sandbox:true,webSecurity:true,
      webviewTag:false,devTools:false,spellcheck:false,backgroundThrottling:true
    }})
    this.view=site
    const page=site.webContents
    page.setWindowOpenHandler(({url,disposition})=>{
      if (webAddress(url) && ["foreground-tab","background-tab"].includes(disposition)) this.navigate(url)
      return {action:"deny"}
    })
    page.on("will-navigate",event=>{ if (!webAddress(event.url)) event.preventDefault() })
    page.on("will-redirect",event=>{ if (!webAddress(event.url)) event.preventDefault() })
    page.on("did-start-navigation",({url,isSameDocument,isMainFrame})=>{
      if(!isMainFrame || isSameDocument) return
      this.ready=false
      if(webAddress(url)) this.address=url
      this.update()
    })
    page.on("did-navigate-in-page",(_,url,main)=>{
      if(main && webAddress(url)) {this.address=url;this.update()}
    })
    page.on("did-finish-load",()=>{
      const url=page.getURL()
      if(!webAddress(url)) return
      this.ready=true
      this.address=url
      this.update()
      layout()
      page.focus()
    })
    page.on("did-fail-load",(_event,err,_description,_url,main)=>{
      if(main && err!==-3) { this.ready=false;this.update(true) }
    })
    page.on("enter-html-full-screen",()=>page.executeJavaScript("document.exitFullscreen()").catch(()=>{}))
    browser.contentView.addChildView(site)
    const layout=()=>{
      const [width,h]=browser.getContentSize()
      site.setBounds({x:0,y:height,width,height:h-height})
      site.setVisible(this.ready)
    }
    layout()
    browser.on("resize",layout)
    browser.on("closed",()=>{
      this.view=undefined
      this.frame=undefined
      this.address=""
      this.ready=false
      if (!page.isDestroyed()) page.close()
      void isolated.clearStorageData()
    })
    browser.webContents.on("did-finish-load",()=>this.update())
    void browser.loadFile(toolbar)
  }

  close() { this.frame?.destroy() }

  private async inspect() {
    const view=this.view
    if (!view || !this.ready || view.webContents.isDestroyed()) throw new Issue("refresh")
    const page=view.webContents
    const info:ReturnType<typeof inspectPage>=await page.executeJavaScriptInIsolatedWorld(1001,
      [{code:"("+inspectPage.toString()+")()"}])
    const snapshot=await page.capturePage()
    if (snapshot.isEmpty() || !this.ready || this.view!==view) throw new Issue("refresh")
    const size=snapshot.getSize()
    const scaled=Math.max(size.width,size.height)>2000 ?
      snapshot.resize(size.width>=size.height?{width:2000}:{height:2000}):snapshot
    return {...info,image:scaled.toJPEG(86).toString("base64"),...scaled.getSize()}
  }

  async capture(_id:string,signal:AbortSignal) {
    const snap=await this.inspect()
    signal.throwIfAborted()
    const target=this.target
    if (!target) throw new Issue("refresh")
    return {target,token:randomUUID(),time:Date.now(),stamp:snap.stamp,image:snap.image,
      width:snap.width,height:snap.height,labels:cleanLabels(snap.labels)}
  }

  async act(...[frame,action,signal]:Parameters<Driver["act"]>) {
    if(!this.frame || !this.view || !this.ready) throw new Issue("refresh")
    const wc=this.view.webContents
    this.frame.show()
    wc.focus()
    const state=await this.inspect()
    signal.throwIfAborted()
    if (!wc.isFocused() || !verifyPage(frame.stamp,state.stamp,action) ||
        !unchanged(pixels(frame.image),pixels(state.image),action,"label" in action && !!action.label)) throw new Issue("refresh")
    const {width,height}=this.view.getBounds()
    switch(action.kind) {
      case "point":
        await wc.executeJavaScriptInIsolatedWorld(1001,[{code:"("+markPoint.toString()+")("+action.x+","+action.y+")"}])
        break
      case "click": {
        const at={x:Math.floor(action.x*width),y:Math.floor(action.y*height),button:"left" as const,clickCount:1}
        await wc.sendInputEvent({...at,type:"mouseDown"})
        await wc.sendInputEvent({...at,type:"mouseUp"})
        break
      }
      case "scroll":
        await wc.sendInputEvent({type:"mouseWheel",x:Math.floor(width/2),y:Math.floor(height/2),
          deltaX:0,deltaY:action.direction==="up"?450:-450,canScroll:true})
        break
      case "type":
        if(!state.editable) throw new Issue("notEditable")
        await wc.insertText(action.text)
        break
    }
  }
}
