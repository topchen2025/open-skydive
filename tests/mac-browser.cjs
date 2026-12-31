// Opt-in smoke test. Chrome receives a new local-only page. macOS may ask
// for Automation, Screen Recording and Accessibility access for the test host.
const assert = require("node:assert/strict")
const {execFileSync}=require("node:child_process")
const {randomUUID}=require("node:crypto")
const http=require("node:http")
const {setTimeout:pause}=require("node:timers/promises")
const {mergeLabels,localIntent}=require("../dist/core/intent")
if (process.platform!=="darwin") throw new Error("Use macOS with Google Chrome installed")
const title="Skydive test "+randomUUID().slice(0,8)
const expected="Kyoto 京都 · Ferry 18:30 🌊"
let result
const server=http.createServer((request,response)=>{
  if(request.method==="POST" && request.url==="/result") {
    let body=""
    request.setEncoding("utf8")
    request.on("data",s=>body+=s)
    request.on("end",()=>{ result=body; response.writeHead(204).end() })
    return
  }
  response.setHeader("Content-Type","text/html; charset=utf-8")
  response.setHeader("Cache-Control","no-store")
  response.end(`<!doctype html><title>${title}</title><style>
    body{padding:80px;background:white;color:#112;font:20px Arial}
    input,button{display:block;width:560px;padding:14px;margin:42px 0;font:24px Arial}
    </style><h1>Trip planner</h1><input type="text" autocomplete="off" placeholder="Destination">
    <button onclick="fetch('/result',{method:'POST',body:document.querySelector('input').value})">Choose destination</button>`)
})

const chrome=action=>execFileSync("osascript",["-e",'tell application "Google Chrome" to '+action],{encoding:"utf8"}).trim()
function call(op,args={}) {
  const value=JSON.parse(execFileSync("native/bin/bridge",[],{
    input:JSON.stringify({op,...args}),timeout:20000,maxBuffer:12*1024*1024
  }))
  assert.equal(value.error,undefined,"Native "+op+" returned "+value.error)
  return value
}
async function test(){
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve))
  const address="http://127.0.0.1:"+server.address().port+"/"
  const id=Number(chrome("get id of (make new window)"))
  try {
    chrome("set bounds of window id "+id+" to {140,100,1220,870}")
    chrome("set URL of active tab of window id "+id+' to "'+address+'"')
    await pause(1400)
    const target=call("list").targets.find(t=>t.name.includes(title) && t.name.includes("Chrome"))
    assert.ok(target,"Allow Screen Recording to read the test window")
    for(const instruction of ["Click Destination","Type "+expected,"Click Choose destination"]){
      assert.equal(chrome("get URL of active tab of window id "+id),address)
      const capture=call("capture",{id:target.id})
      const step=localIntent(instruction,mergeLabels(capture.labels,capture.controls),"en")
      assert.ok(["click","type"].includes(step.kind))
      const check=call("check",{id:target.id})
      assert.equal(check.stamp,capture.stamp)
      call(step.kind,{id:target.id,stamp:capture.stamp,...step})
      await pause(450)
    }
    // A successful accessibility call does not guarantee a form value changed.
    assert.equal(result,expected)
    console.log("✓ Chrome received the exact mixed-language form value")
  } finally {
    if(chrome("get count of tabs of window id "+id)==="1" &&
       chrome("get URL of active tab of window id "+id)===address) chrome("close window id "+id)
  }
}
test().catch(error=>{ console.error(error);process.exitCode=1 }).finally(()=>server.close())
