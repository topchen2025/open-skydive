const assert = require("node:assert/strict")
const {execFileSync,spawn}=require("node:child_process")
const {createInterface}=require("node:readline")
const {once}=require("node:events")
const {setTimeout:pause}=require("node:timers/promises")
const {recognize,closeOCR}=require("../dist/main/driver")
const path=require("node:path")

if(process.platform!=="win32") throw new Error("Use the Windows runner")
const fixture=spawn("powershell.exe",["-NoProfile","-STA","-File",path.resolve("tests/window.ps1")],{stdio:["ignore","pipe","inherit"]})
const stdout=createInterface({input:fixture.stdout})
const timeout=setTimeout(()=>{fixture.kill();throw Error("Windows fixture timed out")},45000)

function run(op,extra={}) {
  const result=JSON.parse(execFileSync("native/bin/windows/Bridge.exe",[],{
    input:JSON.stringify({op,host:process.pid,...extra}),maxBuffer:12*1024*1024,timeout:15000,windowsHide:true
  }).toString("utf8").replace(/^\uFEFF/,""))
  assert.equal(result.error,undefined,"Native "+op+" returned "+result.error)
  return result
}

async function test(){
  const [title]=await once(stdout,"line")
  await pause(650)
  const target=run("list").targets.find(t=>t.name===title.trim())
  assert.ok(target,"Fixture found in window list")
  const capture=run("capture",target)
  const {image,width,height,stamp}=capture
  assert.ok(width>250 && height>160 && image.length>1000)
  const labels=await recognize(image,width,height,new AbortController().signal)
  const button=labels.find(l=>/Schedule/i.test(l.text))
  assert.ok(button,"Windows offline OCR found Schedule")
  const response=once(stdout,"line")
  run("type",{...target,stamp,text:"Kyoto 123"})
  await pause(350)
  run("click",{...target,stamp,x:button.x+button.w/2,y:button.y+button.h/2})
  const [actual]=await response
  assert.equal(actual.trim(),"received=Kyoto 123")
  console.log("✓ Windows native window discovery, PrintWindow, local OCR, typing and click")
}
test().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>{
  clearTimeout(timeout)
  fixture.kill()
  closeOCR()
})
