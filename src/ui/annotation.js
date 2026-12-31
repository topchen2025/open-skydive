const [language,x,y]=location.hash.slice(1).split(",")
const el=id=>document.getElementById(id)
const mark=el("mark"), sheet=el("sheet"), text=el("text")
document.documentElement.lang=language==="zh"?"zh-CN":"en"

if (x && y) {
  sheet.setAttribute("hidden","")
  document.querySelector("nav").hidden=true
  mark.hidden=false
  mark.style.left=Number(x)*100+"%"
  mark.style.top=Number(y)*100+"%"
} else {
  const tools=["ink","arrow","box","label"]
  const labels=language==="zh"?["画笔","箭头","方框","文字","撤销","完成  Esc"]:["Pen","Arrow","Box","Text","Undo","Done  Esc"]
  const ns="http://www.w3.org/2000/svg"
  let mode, path, key, start
  function pick(name){
    mode=name
    for(const tool of tools) el(tool).setAttribute("aria-pressed",String(tool===mode))
  }
  ;[...tools,"undo","done"].forEach((name,i)=>{
    el(name).textContent=labels[i]
    el(name).onclick=()=>name==="undo"?sheet.lastChild?.remove():name==="done"?window.close():pick(name)
  })
  pick("ink")
  text.setAttribute("aria-label",labels[3])
  text.onkeydown=event=>{if (event.key==="Enter" && !event.isComposing)text.blur()}
  text.onblur=()=>{
    if(text.value.trim()){
      const word=document.createElementNS(ns,"text")
      word.setAttribute("x",text.style.left)
      word.setAttribute("y",parseFloat(text.style.top)+20)
      word.setAttribute("fill","#b33009")
      word.setAttribute("stroke","white")
      word.style.cssText="font-size:21px;font-weight:650;paint-order:stroke"
      word.textContent=text.value
      sheet.append(word)
    }
    text.hidden=true
    text.value=""
  }
  sheet.onpointerdown=event=>{
    if(event.button!==0 || !event.isPrimary) return
    text.blur()
    const {clientX:x,clientY:y}=event
    if (mode==="label"){
      text.hidden=false
      text.style.left=Math.min(x,innerWidth-text.offsetWidth-8)+"px"
      text.style.top=Math.min(y,innerHeight-text.offsetHeight-8)+"px"
      text.focus()
      return
    }
    sheet.setPointerCapture(key=event.pointerId)
    start={x,y}
    path=document.createElementNS(ns,"path")
    path.setAttribute("d",`M${x} ${y}l.1 .1`)
    path.style.filter="drop-shadow(0 1px 1px #fff)"
    sheet.append(path)
  }
  sheet.onpointermove=event=>{
    if(!path || event.pointerId!==key) return
    const {clientX:x,clientY:y}=event
    let d=`M${start.x} ${start.y}`
    if(mode==="ink") d=path.getAttribute("d")+` L${x} ${y}`
    if(mode==="box") d+=` H${x}V${y}H${start.x}Z`
    if(mode==="arrow"){
      const angle=Math.atan2(y-start.y,x-start.x)
      const arm=angle=>` M${x} ${y} l${-19*Math.cos(angle)} ${-19*Math.sin(angle)}`
      d+=` L${x} ${y}`+arm(angle-.5)+arm(angle+.5)
    }
    path.setAttribute("d",d)
  }
  sheet.onlostpointercapture=()=>{path=undefined}
  document.onkeydown=event=>{
    if(event.key==="Escape")window.close()
    if(text.hidden && (event.ctrlKey||event.metaKey) && event.key.toLowerCase()==="z") sheet.lastChild?.remove()
  }
}
