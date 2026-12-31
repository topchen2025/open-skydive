import { contextBridge, ipcRenderer } from "electron"
import type { API } from "../core/types"

const api:API = {
  settings:()=>ipcRenderer.invoke("settings"),
  save:(...args)=>ipcRenderer.invoke("save",...args),
  customize:options=>ipcRenderer.invoke("customize",options),
  listModels:(...args)=>ipcRenderer.invoke("listModels",...args),
  test:()=>ipcRenderer.invoke("test"),
  site:()=>ipcRenderer.invoke("site"),
  targets:()=>ipcRenderer.invoke("targets"),
  openPrivacy:pane=>ipcRenderer.invoke("openPrivacy",pane),
  capture:(...args)=>ipcRenderer.invoke("capture",...args),
  watch:token=>ipcRenderer.invoke("watch",token),
  onFrame:callback=>{ipcRenderer.on("preview",(_,token,image)=>callback(token,image))},
  observe:token=>ipcRenderer.invoke("observe",token),
  compact:on=>ipcRenderer.invoke("compact",on),
  compactSize:height=>ipcRenderer.invoke("compactSize",height),
  windowAction:action=>ipcRenderer.invoke("windowAction",action),
  nextStep:(token,ms)=>ipcRenderer.invoke("nextStep",token,ms),
  annotate:(...args)=>ipcRenderer.invoke("annotate",...args),
  selectPoint:(...args)=>ipcRenderer.invoke("selectPoint",...args),
  plan:query=>ipcRenderer.invoke("plan",query),
  execute:(...args)=>ipcRenderer.invoke("execute",...args),
  cancel:clear=>ipcRenderer.invoke("cancel",clear),
  mute:()=>ipcRenderer.invoke("mute"),
  listen:lang=>ipcRenderer.invoke("listen",lang),
  talk:(token,id)=>ipcRenderer.invoke("talk",token,id),
  onTalk:callback=>{ipcRenderer.on("talk-update",(_,id,event)=>callback(id,event))},
  pin:on=>ipcRenderer.invoke("pin",on),
  onEvent:callback=>{ipcRenderer.on("event",(_,value,detail)=>callback(value,detail))}
}
contextBridge.exposeInMainWorld("sky",api)
