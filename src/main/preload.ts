import { contextBridge, ipcRenderer } from "electron"
import type { API } from "../core/types"

const api:API = {
  settings:()=>ipcRenderer.invoke("settings"),
  save:(...args)=>ipcRenderer.invoke("save",...args),
  test:()=>ipcRenderer.invoke("test"),
  site:()=>ipcRenderer.invoke("site"),
  targets:()=>ipcRenderer.invoke("targets"),
  capture:id=>ipcRenderer.invoke("capture",id),
  selectPoint:(...args)=>ipcRenderer.invoke("selectPoint",...args),
  plan:query=>ipcRenderer.invoke("plan",query),
  execute:ticket=>ipcRenderer.invoke("execute",ticket),
  cancel:clear=>ipcRenderer.invoke("cancel",clear),
  listen:lang=>ipcRenderer.invoke("listen",lang),
  pin:on=>ipcRenderer.invoke("pin",on),
  onEvent:callback=>{ipcRenderer.on("event",(_,value)=>callback(value))}
}
contextBridge.exposeInMainWorld("sky",api)
