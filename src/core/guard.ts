import type { Action } from "./session"

// Compare small luminance grids instead of JPEG bytes. Tiny changes such as a
// blinking caret are common, but a new dialog or a moved button should stop us.
export function unchanged(a:Buffer,b:Buffer,plan:Action,targetOnly=false):boolean {
  if (a.length!==b.length || a.length!==128*80*4) return false
  let changed = 0, nearby = 0
  for (let i = 0; i<a.length; i+=4) {
    const delta = Math.abs(a[i]-b[i])+Math.abs(a[i+1]-b[i+1])+Math.abs(a[i+2]-b[i+2])
    if (delta < 66) continue
    changed++
    if ("x" in plan && Math.abs(i/4%128-128*plan.x)<6 &&
        Math.abs(Math.floor(i/512)-80*plan.y)<4) nearby++
  }
  return (changed < 190 || (targetOnly && "x" in plan)) && nearby < 5
}

type PageSignature={page:string,active:unknown,targets:unknown[]}
export function verifyPage(before:string,after:string,action:Action) {
  if ("label" in action && action.label) {
    const a:PageSignature=JSON.parse(before), b:PageSignature=JSON.parse(after)
    const target=a.targets[action.label-1]
    // IDs are local to a snapshot. Other controls can appear or disappear,
    // but the selected element must still have the very same role and bounds.
    return !!target && a.page===b.page && b.targets.some(t=>JSON.stringify(t)===JSON.stringify(target))
  }
  return before===after
}
