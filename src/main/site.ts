import { BrowserWindow, ipcMain, session, WebContentsView } from "electron"
import { setTimeout as delay } from "node:timers/promises"
import { randomUUID } from "node:crypto"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { Issue, cleanLabels } from "../core/intent"
import type { Driver } from "../core/session"
import type { Box, Language } from "../core/types"
import { unchanged, verifyPage } from "../core/guard"
import { pixels } from "./driver"
import { webAddress } from "../core/address"

const toolbar = path.resolve(__dirname,"../ui/browser.html")
export const siteId = "browser"
const height = 55

// Runs in an isolated world. No form values leave the page.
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
  // Two fields may have no name or id and look identical. Give each DOM
  // node a private identity in the isolated world. Never store its value.
  const world=globalThis as typeof globalThis & {fieldIds?:WeakMap<Element,string>}
  const ids=world.fieldIds??=new WeakMap<Element,string>()
  if (active && editable(active) && !ids.has(active)) ids.set(active,crypto.randomUUID())
  // Use a visible <label for> or aria-labelledby without walking into
  // editable content, reading a field value or taking text from a hidden node.
  function fieldName(el:HTMLElement) {
    if (!el.matches(fields)) return ""
    const sources=Array.from((el as HTMLInputElement).labels??[]) as HTMLElement[]
    for (const id of (el.getAttribute("aria-labelledby")||"").split(/\s+/).slice(0,4)) {
      const part=id && document.getElementById(id)
      if (part) sources.push(part)
    }
    for (const item of sources) {
      const box=item.getBoundingClientRect()
      if (box.bottom<=0 || box.top>=height || box.right<=0 || box.left>=width ||
          !item.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) ||
          item.closest(fields) || item.querySelector(fields)) continue
      const title=item.innerText.trim()
      if (title && title.length<=140) return title
    }
    return ""
  }
  const signature=[]
  const candidates=[...Array.from(document.querySelectorAll<HTMLElement>(actions)).slice(0,3500),
    ...Array.from(document.querySelectorAll<HTMLElement>("h1,h2,h3,p,li,td,th,label")).slice(0,2000)
      .filter(n=>!n.closest(actions) && !n.querySelector(actions) && !(n instanceof HTMLLabelElement && n.control))]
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
      (el.matches(fields)?fieldName(el):el.innerText) || el.title || el.querySelector("img")?.alt ||
      (editable(el) ? (el.matches('input[type=search],[role=searchbox]')?"Search field":"Text field") : "")).trim().replace(/\s+/g," ").slice(0,280)
    if (!text) continue
    const role=el.matches(fields)?"input":el.getAttribute("role") || (el.matches("a")?"link":el.matches("button")?"button":"")
    labels.push({text,role,x:left/width,y:top/height,w:(right-left)/width,h:(bottom-top)/height})
    signature.push([el.tagName,el.id,el.getAttribute("role"),el.closest("a")?.href,
      el.getAttribute("type"),el.getAttribute("name"),el.closest("form")?.action,text,
      Math.round(left),Math.round(top),Math.round(right),Math.round(bottom)])
  }
  return {
    labels,editable:editable(active),input:active instanceof HTMLInputElement && editable(active),
    stamp:JSON.stringify({
      page:JSON.stringify([location.href,performance.timeOrigin,scrollX,scrollY,width,height]),
      active:[active?.tagName,active?.id,active?.getAttribute("name"),active && ids.get(active)],targets:signature
    })
  }
}

// Focusing a search field should never click a button or move the pointer.
// Recheck the exact visible input at insertion time, in the same browser task.
function searchInput(field:Box,text?:string) {
  const x=(field.x+field.w/2)*innerWidth, y=(field.y+field.h/2)*innerHeight
  const hit=document.elementFromPoint(x,y)
  if (!(hit instanceof HTMLInputElement) || !["text","search"].includes(hit.type) ||
      hit.matches(":disabled,[readonly],[aria-disabled=true]") ||
      /password|one-time-code|cc-|transaction/i.test(hit.autocomplete)) return false
  const b=hit.getBoundingClientRect()
  if (Math.abs(b.x/innerWidth-field.x)>=.005 || Math.abs(b.width/innerWidth-field.w)>=.005 ||
      Math.abs(b.y/innerHeight-field.y)>=.005 || Math.abs(b.height/innerHeight-field.h)>=.005) return false
  if (text===undefined) hit.focus({preventScroll:true})
  else {
    if (document.activeElement!==hit || hit.value.length || !document.hasFocus()) return false
    if (!document.execCommand("insertText",false,text)) return false
  }
  return document.activeElement===hit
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

  constructor(private readonly usePage:(existing?:boolean)=>void, private readonly language:()=>Language) {
    ipcMain.on("browser-nav",(event,command:string,input:unknown)=>{
      if (!this.frame || event.senderFrame!==this.frame.webContents.mainFrame ||
          event.senderFrame.url!==pathToFileURL(toolbar).href || !this.view) return
      const wc=this.view.webContents
      if(command==="existing") this.usePage(true)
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
      this.frame.webContents.send("browser-state",this.address,this.ready,this.language(),error,
        this.view?.webContents.navigationHistory.canGoBack(),this.view?.webContents.navigationHistory.canGoForward())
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
      if(main && err!==-3) { this.ready=false;site.setVisible(false);this.update(true) }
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

  placement() {
    if (!this.frame || !this.view || !this.ready) throw new Issue("refresh")
    this.frame.show()
    const content=this.frame.getContentBounds(), view=this.view.getBounds()
    return {...view,x:content.x+view.x,y:content.y+view.y}
  }

  // Keep the isolated site on its own rendering path. This preview does
  // not inspect page text or read form controls.
  async watch(signal:AbortSignal, show:(image:string)=>void) {
    const view=this.view
    if (!view) throw new Issue("refresh")
    while (!signal.aborted) {
      if (this.view!==view || view.webContents.isDestroyed() || this.frame?.isMinimized())
        throw new Issue("refresh")
      if (this.ready) {
        const shot=await view.webContents.capturePage()
        if (!signal.aborted && this.view===view && this.ready && !shot.isEmpty()) {
          const {width,height}=shot.getSize()
          const scaled=Math.max(width,height)>1280?
            shot.resize(width>=height?{width:1280}:{height:1280}):shot
          show(scaled.toJPEG(74).toString("base64"))
        }
      }
      await delay(125,undefined,{signal})
    }
  }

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

  // A click may start a slow page load or several redirects. Wait for that
  // navigation to settle. Never replay the click or issue a second navigation.
  private async waitForPage(signal:AbortSignal) {
    if (this.ready) return
    const wc=this.view?.webContents
    if (!wc || wc.isDestroyed() || !wc.isLoading()) throw new Issue("refresh")
    signal.throwIfAborted()
    await new Promise<void>((resolve,reject)=>{
      const done=()=>{
        clearTimeout(timer)
        signal.removeEventListener("abort",done)
        wc.off("did-finish-load",done)
        wc.off("did-stop-loading",done)
        wc.off("destroyed",done)
        if (signal.aborted || wc!==this.view?.webContents || !this.ready) reject(new Issue("refresh"))
        else resolve()
      }
      const timer=setTimeout(done,12000)
      signal.addEventListener("abort",done,{once:true})
      wc.once("did-finish-load",done)
      wc.once("did-stop-loading",done)
      wc.once("destroyed",done)
    })
  }

  async capture(_id:string,signal:AbortSignal) {
    await this.waitForPage(signal)
    const snap=await this.inspect()
    signal.throwIfAborted()
    const target=this.target
    if (!target) throw new Issue("refresh")
    return {target,token:randomUUID(),time:Date.now(),stamp:snap.stamp,image:snap.image,
      width:snap.width,height:snap.height,labels:cleanLabels(snap.labels)}
  }

  async act(...[frame,action,signal,field,quiet]:Parameters<Driver["act"]>) {
    if(!this.frame || !this.view || !this.ready) throw new Issue("refresh")
    const wc=this.view.webContents
    this.frame.show()
    wc.focus()
    const state=await this.inspect()
    if (quiet && !await quiet(frame.target.id,signal)) throw new Issue("takeover")
    signal.throwIfAborted()
    if (!wc.isFocused() || !verifyPage(frame.stamp,state.stamp,action) ||
        !unchanged(pixels(frame.image),pixels(state.image),action,"label" in action && !!action.label)) throw new Issue("refresh")
    if (field && (action.kind==="click" || action.kind==="type")) {
      const {x,y,w,h}=field
      const params=JSON.stringify([{x,y,w,h},...action.kind==="type"?[action.text]:[]])
      const ok=await wc.executeJavaScriptInIsolatedWorld(1001,[{code:"("+searchInput.toString()+")(..."+params+")"}])
      if (!ok) throw new Issue("notEditable")
      return
    }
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
          deltaX:0,deltaY:(action.direction==="up"?1:-1)*(action.distance==="small"?112:
            action.distance==="page"?Math.round(height*.85):450),canScroll:true})
        break
      case "press":
        if (!state.input) throw new Issue("notEditable")
        await wc.sendInputEvent({type:"keyDown",keyCode:action.key})
        // Chromium's default single-line form submission runs on the
        // character event, after the page can cancel the keydown.
        if (action.key==="Enter") await wc.sendInputEvent({type:"char",keyCode:"\r"})
        await wc.sendInputEvent({type:"keyUp",keyCode:action.key})
        break
      case "type":
        if(!state.editable) throw new Issue("notEditable")
        await wc.insertText(action.text)
        break
    }
  }
}
