import { contextBridge, ipcRenderer } from "electron"
import type { API } from "../core/types"

const api:API = {
  settings:()=>ipcRenderer.invoke("settings"),
  save:(...args)=>ipcRenderer.invoke("save",...args),
  customize:options=>ipcRenderer.invoke("customize",options),
  test:()=>ipcRenderer.invoke("test"),
  site:()=>ipcRenderer.invoke("site"),
  targets:()=>ipcRenderer.invoke("targets"),
  openPrivacy:pane=>ipcRenderer.invoke("openPrivacy",pane),
  capture:id=>ipcRenderer.invoke("capture",id),
  observe:token=>ipcRenderer.invoke("observe",token),
  compact:on=>ipcRenderer.invoke("compact",on),
  compactSize:height=>ipcRenderer.invoke("compactSize",height),
  windowAction:action=>ipcRenderer.invoke("windowAction",action),
  countdown:milliseconds=>ipcRenderer.invoke("countdown",milliseconds),
  annotate:(...args)=>ipcRenderer.invoke("annotate",...args),
  selectPoint:(...args)=>ipcRenderer.invoke("selectPoint",...args),
  plan:query=>ipcRenderer.invoke("plan",query),
  execute:ticket=>ipcRenderer.invoke("execute",ticket),
  cancel:clear=>ipcRenderer.invoke("cancel",clear),
  mute:()=>ipcRenderer.invoke("mute"),
  listen:lang=>ipcRenderer.invoke("listen",lang),
  pin:on=>ipcRenderer.invoke("pin",on),
  onEvent:callback=>{ipcRenderer.on("event",(_,value,detail)=>callback(value,detail))}
}
contextBridge.exposeInMainWorld("sky",api)
