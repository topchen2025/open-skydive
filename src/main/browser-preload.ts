import { contextBridge,ipcRenderer } from "electron"
contextBridge.exposeInMainWorld("browserBar",{
  navigate:(command:string,input:string)=>ipcRenderer.send("browser-nav",command,input),
  onState:(fn:(...args:unknown[])=>void)=>ipcRenderer.on("browser-state",(_event,...args)=>fn(...args))
})
