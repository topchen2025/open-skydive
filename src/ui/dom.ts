import type { Reply } from "../core/types"
import { Issue } from "../core/intent"

export const el = (id:string) => document.getElementById(id)!
export const q = (selector:string) => document.querySelector<HTMLElement>(selector)!
export const dialog = (id:string) => el(id) as HTMLDialogElement
export const input = (id:string) => el(id) as HTMLInputElement
export const button = (id:string) => el(id) as HTMLButtonElement
export const select = (id:string) => el(id) as HTMLSelectElement
export const bind = (id:string,fn:()=>void) => { el(id).onclick=fn }
export const text = (id:string,value:string) => { el(id).textContent=value }
export function value<T>(result: Reply<T>):T {
  if (!result.ok) throw new Issue(result.error)
  return result.value
}
