import { app, nativeImage, screen } from "electron"
import { execFile, spawn } from "node:child_process"
import { createInterface } from "node:readline"
import type { Heard } from "../core/talk"
import { randomUUID } from "node:crypto"
import path from "node:path"
import type { Worker } from "tesseract.js"
import { mergeLabels, Issue } from "../core/intent"
import { unchanged } from "../core/guard"
import type { Driver } from "../core/session"
import type { Language, Target } from "../core/types"

const windows = process.platform === "win32"
function executable() {
  const root = app.isPackaged ? process.resourcesPath : path.resolve(__dirname,"../../native/bin")
  return path.join(root,windows?"windows/Bridge.exe":"bridge")
}

function call(op:string, args:Record<string,unknown>, signal:AbortSignal, partial?:(text:string)=>void):Promise<any> {
  return new Promise((resolve,reject)=>{
    const child = execFile(executable(),[],{
      windowsHide:true,timeout:op==="voice" ? 40000:20000,maxBuffer:12*1024*1024,signal,encoding:"utf8"
    },(error,output)=>{
      if (error) return reject(new Issue(signal.aborted?"cancelled":"native"))
      try {
        const result = JSON.parse(partial?output.trim().split("\n").at(-1)!:output)
        if (result.error) reject(new Issue(result.error))
        else resolve(result)
      } catch { reject(new Issue("native")) }
    })
    if (partial && child.stdout) {
      let pending=""
      child.stdout.setEncoding("utf8")
      child.stdout.on("data",(chunk:string)=>{
        const lines=(pending+chunk).split("\n")
        pending=lines.pop()!
        for (const line of lines) {
          try {
            const item=JSON.parse(line)
            if (typeof item.partial==="string") partial(item.partial.slice(0,500))
          } catch { /* Only complete progress messages are displayed. */ }
        }
      })
    }
    child.stdin?.on("error",()=>{})
    child.stdin?.end(JSON.stringify({...args,op,host:process.pid}))
  })
}

// The voice and Escape helpers emit a line per event. Streaming keeps Stop
// responsive even while another helper is reading or interacting with a window.
async function events(op:"talk"|"escape",language:Language,signal:AbortSignal,receive:(data:any)=>void) {
  signal.throwIfAborted()
  const child=spawn(executable(),[],{windowsHide:true,stdio:["pipe","pipe","ignore"]})
  const close=()=>{ if (!child.killed) child.kill() }
  signal.addEventListener("abort",close,{once:true})
  child.on("error",()=>child.stdout.destroy())
  child.stdin.on("error",()=>{})
  const input=createInterface({input:child.stdout,crlfDelay:Infinity})
  child.stdin.end(JSON.stringify({op,host:process.pid,language}))
  try {
    for await (const line of input) {
      if (signal.aborted) return
      if (line.length>14000) throw new Issue("badText")
      const data=JSON.parse(line)
      if (data?.error) throw new Issue(data.error)
      receive(data)
    }
  } finally {
    signal.removeEventListener("abort",close)
    input.close()
    close()
  }
}

let ocr:Promise<Worker>|undefined
export function closeOCR() {
  const active = ocr
  ocr = undefined
  void active?.then(worker=>worker.terminate()).catch(()=>{})
}

export async function recognize(image:string,width:number,height:number,signal:AbortSignal) {
  const { createWorker, OEM, PSM } = require("tesseract.js") as typeof import("tesseract.js")
  const langPath = path.resolve(__dirname,"../ocr").replace(/app\.asar([\\/])/,"app.asar.unpacked$1")
  const workerPath = path.join(path.dirname(require.resolve("tesseract.js")),"worker-script","node","index.js")
    .replace(/app\.asar([\\/])/,"app.asar.unpacked$1")
  signal.throwIfAborted()
  ocr ??= createWorker("eng+chi_sim",OEM.LSTM_ONLY,{langPath, workerPath, cacheMethod:"none", errorHandler:closeOCR})
  try {
    const worker = await ocr
    signal.throwIfAborted()
    await worker.setParameters({tessedit_pageseg_mode:PSM.SPARSE_TEXT})
    const result = await worker.recognize(Buffer.from(image,"base64"),{},{blocks:true})
    return (result.data.blocks ?? []).flatMap(block=>block.paragraphs.flatMap(p=>p.lines.map(line=>{
      const {x0,x1,y0,y1} = line.bbox
      return {text:line.text,x:x0/width,y:y0/height,w:(x1-x0)/width,h:(y1-y0)/height}
    })))
  } catch {
    closeOCR()
    throw new Issue(signal.aborted ? "cancelled" : "ocr")
  }
}

export function pixels(image:string) {
  const bitmap = nativeImage.createFromBuffer(Buffer.from(image,"base64"))
  if (bitmap.isEmpty()) throw new Issue("captureFailed")
  return bitmap.resize({width:128,height:80,quality:"good"}).toBitmap()
}

// Bind still requests to the same ScreenCaptureKit session as the preview.
// Only one outstanding read is allowed. Cancellation invalidates its nonce.
class LiveStills {
  private pending?:{nonce:string,finish:(data:any)=>void}
  constructor(readonly id:string,private readonly send:(line:string)=>void) {}
  read(op:"capture"|"check",args:Record<string,unknown>,signal:AbortSignal):Promise<any> {
    signal.throwIfAborted()
    if (this.pending) throw new Issue("refresh")
    const nonce=randomUUID()
    return new Promise((resolve,reject)=>{
      const finish=(data:any)=>{
        if (this.pending?.nonce!==nonce) return
        this.pending=undefined
        clearTimeout(timeout)
        signal.removeEventListener("abort",cancel)
        if (data.error) reject(new Issue(data.error))
        else resolve(data)
      }
      const cancel=()=>finish({error:"cancelled"})
      const timeout=setTimeout(()=>finish({error:"captureFailed"}),20000)
      this.pending={nonce,finish}
      signal.addEventListener("abort",cancel,{once:true})
      this.send(JSON.stringify({...args,id:this.id,host:process.pid,nonce,op})+"\n")
    })
  }
  receive(line:string) {
    const data=JSON.parse(line)
    if (this.pending && data.nonce===this.pending.nonce) this.pending.finish(data)
  }
  close() { this.pending?.finish({error:"refresh"}) }
}

export class Desktop implements Driver {
  private stills?:LiveStills
  private available:Target[] = []

  async targets(signal:AbortSignal):Promise<Target[]> {
    const result = await call("list",{},signal)
    this.available = result.targets
    return this.available
  }

  // One helper per explicitly selected window. Frames are never written to
  // disk, OCR'd, treated as commands or handed to the model provider.
  async watch(id:string, signal:AbortSignal, show:(image:string)=>void) {
    if (!this.available.some(item=>item.id===id)) throw new Issue("refresh")
    signal.throwIfAborted()
    const child=spawn(executable(),[],{windowsHide:true,stdio:["pipe","pipe","ignore"]})
    const stills=windows ? undefined:new LiveStills(id,line=>child.stdin.write(line))
    this.stills=stills
    const close=()=>{
      if (this.stills===stills) this.stills=undefined
      stills?.close()
      if (!child.killed) child.kill()
    }
    signal.addEventListener("abort",close,{once:true})
    child.on("error",()=>child.stdout.destroy())
    child.stdin.on("error",close)
    const startup=setTimeout(close,12000)
    const start=JSON.stringify({op:"watch",id,host:process.pid})
    if (windows) child.stdin.end(start)
    else child.stdin.write(start+"\n")
    let buffer=""
    try {
      child.stdout.setEncoding("utf8")
      for await (const chunk of child.stdout) {
        if (signal.aborted) return
        const lines=(buffer+chunk).split("\n")
        buffer=lines.pop()!
        if (buffer.length>(stills?12_000_000:4_000_000)) throw new Issue("captureFailed")
        for (const line of lines) {
          if (stills && line.startsWith("{")) { stills.receive(line); continue }
          const jpeg=line.trimEnd()
          if (!jpeg.startsWith("/9j/") || jpeg.length>4_000_000) throw new Issue("captureFailed")
          clearTimeout(startup)
          show(jpeg)
        }
      }
      if (!signal.aborted) throw new Issue("refresh")
    } finally {
      clearTimeout(startup)
      signal.removeEventListener("abort",close)
      close()
    }
  }

  async quiet(id:string,elapsed:number,signal:AbortSignal) {
    const result=await call("attention",{id},signal)
    return result.selected===true && Number.isFinite(result.idle) && result.idle>=elapsed
  }

  async escape(signal:AbortSignal,stop:()=>void,ready:()=>void) {
    await events("escape","en",signal,item=>{
      if (item.ready===true) ready()
      else if (item.stop===true) stop()
    })
  }

  async talk(language:Language,signal:AbortSignal,heard:(event:Heard)=>void) {
    await events("talk",language,signal,item=>{
      if (item.ready===true) heard({ready:true})
      else if (typeof item.text==="string" && typeof item.final==="boolean") heard({text:item.text,final:item.final})
      else throw new Issue("noVoice")
    })
  }

  async listen(language:Language,signal:AbortSignal,partial:(text:string)=>void):Promise<string> {
    const result = await call("voice",{language},signal,partial)
    return result.text
  }

  private read(op:"capture"|"check",args:{id:string,stamp?:string,foreground?:boolean},signal:AbortSignal) {
    return this.stills?.id===args.id ? this.stills.read(op,args,signal):call(op,args,signal)
  }

  async capture(id:string,signal:AbortSignal) {
    const target = this.available.find(item=>item.id===id)
    if (!target) throw new Issue("refresh")
    const {image,width,height,stamp,labels,name,controls,foreground,focused} = await this.read("capture",{id},signal)
    const grid = pixels(image)
    if (!grid.some((v,i)=>i%4!==3 && v>16)) throw new Issue("captureFailed")
    const items = windows ? await recognize(image,width,height,signal) : labels
    // A tab can navigate without changing the native window ID.
    const current=name?{id,name}:target
    return {target:current,image,width,height,stamp,foreground,focused,labels:mergeLabels(items,controls),token:randomUUID(),time:Date.now()}
  }

  async activate(id:string,name:string,signal:AbortSignal) {
    if (!this.available.some(item=>item.id===id && item.name===name)) throw new Issue("refresh")
    await call("activate",{id,name},signal)
  }

  async placement(id:string,stamp:string,signal:AbortSignal) {
    const rect=await call("locate",{id,stamp},signal)
    return windows?screen.screenToDipRect(null,rect):rect
  }

  async act(...[frame,action,signal,field,quiet]:Parameters<Driver["act"]>) {
    const id = frame.target.id
    const fresh = await this.read("check",{id,stamp:frame.stamp,foreground:frame.foreground},signal)
    if (fresh.stamp !== frame.stamp || !unchanged(pixels(frame.image),pixels(fresh.image),action)) {
      throw new Issue("refresh")
    }
    if (quiet && !await quiet(id,signal)) throw new Issue("takeover")
    signal.throwIfAborted()
    const args = "x" in action ? {x:action.x,y:action.y,field} : action.kind === "type" ?
      {text:action.text,field,expected:frame.focused} : action.kind==="press" ? {key:action.key,expected:frame.focused}:{direction:action.direction,distance:action.distance}
    await call(action.kind,{id,stamp:frame.stamp,...args},signal)
  }
}
