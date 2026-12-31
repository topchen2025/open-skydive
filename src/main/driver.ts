import { app, nativeImage } from "electron"
import { execFile } from "node:child_process"
import { randomUUID } from "node:crypto"
import path from "node:path"
import type { Worker } from "tesseract.js"
import { cleanLabels, Issue } from "../core/intent"
import { unchanged } from "../core/guard"
import type { Driver } from "../core/session"
import type { Language, Target } from "../core/types"

const windows = process.platform === "win32"
function call(op:string, args:Record<string,unknown>, signal:AbortSignal):Promise<any> {
  const root = app.isPackaged ? process.resourcesPath : path.resolve(__dirname,"../../native/bin")
  const bin = path.join(root,windows?"windows/Bridge.exe":"bridge")
  return new Promise((resolve,reject)=>{
    const child = execFile(bin,[],{
      windowsHide:true,timeout:op==="voice" ? 40000:20000,maxBuffer:12*1024*1024,signal,encoding:"utf8"
    },(error,output)=>{
      if (error) return reject(new Issue(signal.aborted?"cancelled":"native"))
      try {
        const result = JSON.parse(output)
        if (result.error) reject(new Issue(result.error))
        else resolve(result)
      } catch { reject(new Issue("native")) }
    })
    child.stdin?.on("error",()=>{})
    child.stdin?.end(JSON.stringify({...args,op,host:process.pid}))
  })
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

export class Desktop implements Driver {
  private available:Target[] = []

  async targets(signal:AbortSignal):Promise<Target[]> {
    const result = await call("list",{},signal)
    this.available = result.targets
    return this.available
  }

  async listen(language:Language,signal:AbortSignal):Promise<string> {
    const result = await call("voice",{language},signal)
    return result.text
  }

  async capture(id:string,signal:AbortSignal) {
    const target = this.available.find(item=>item.id===id)
    if (!target) throw new Issue("refresh")
    const {image,width,height,stamp,labels} = await call("capture",{id},signal)
    const grid = pixels(image)
    if (!grid.some((v,i)=>i%4!==3 && v>16)) throw new Issue("captureFailed")
    const items = windows ? await recognize(image,width,height,signal) : labels
    return {target,image,width,height,stamp,labels:cleanLabels(items),token:randomUUID(),time:Date.now()}
  }

  async act(...[frame,action,signal]:Parameters<Driver["act"]>) {
    const id = frame.target.id
    const fresh = await call("check",{id},signal)
    if (fresh.stamp !== frame.stamp || !unchanged(pixels(frame.image),pixels(fresh.image),action)) {
      throw new Issue("refresh")
    }
    signal.throwIfAborted()
    const args = "x" in action ? {x:action.x,y:action.y} : action.kind === "type" ?
      {text:action.text} : {direction:action.direction}
    await call(action.kind,{id,stamp:frame.stamp,...args},signal)
  }
}
