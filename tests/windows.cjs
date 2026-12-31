const assert = require("node:assert/strict")
const {execFileSync,spawn}=require("node:child_process")
const {createInterface}=require("node:readline")
const {once}=require("node:events")
const {setTimeout:pause}=require("node:timers/promises")
const {recognize,closeOCR}=require("../dist/main/driver")
const {localIntent,mergeLabels}=require("../dist/core/intent")
const path=require("node:path")

if(process.platform!=="win32") throw new Error("Use the Windows runner")
const fixture=spawn("powershell.exe",["-NoProfile","-STA","-File",path.resolve("tests/window.ps1")],{stdio:["ignore","pipe","inherit"]})
const stdout=createInterface({input:fixture.stdout})
const timeout=setTimeout(()=>{fixture.kill();throw Error("Windows fixture timed out")},110000)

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
  const step=localIntent("Click Schedule",mergeLabels(labels,capture.controls),"en")
  assert.equal(step.kind,"click")
  const response=once(stdout,"line")
  run("type",{...target,stamp,text:"Kyoto 123"})
  await pause(350)
  run("click",{...target,stamp,x:step.x,y:step.y})
  const [actual]=await response
  assert.equal(actual.trim(),"received=Kyoto 123")
  console.log("✓ Windows native window discovery, PrintWindow, local OCR, typing and click")
}
// Use a temporary profile and a real Chrome window. Playwright hosts the
// test page and checks the result. The native bridge does all interaction.
async function browserTest(){
  const {chromium}=require("playwright")
  const browser=await chromium.launch({channel:"chrome",headless:false,
    args:["--window-size=1024,720"]})
  try {
    const page=await browser.newPage({viewport:null})
    await page.setContent(`<!doctype html><title>Open Skydive browser test</title>
      <style>body{padding:45px;background:white;color:#111;font:20px Arial}
        input,button{display:block;width:420px;font:28px Arial;padding:16px;margin:36px 0}
        input::placeholder{color:#222}</style>
      <h1>Trip planner</h1><input autocomplete="off" placeholder="Destination">
      <button onclick="document.querySelector('output').textContent=document.querySelector('input').value">Schedule</button>
      <output></output>`)
    await page.bringToFront()
    await pause(1500)
    const target=run("list").targets.find(t=>t.name.includes("Open Skydive browser test"))
    assert.ok(target,"Chrome test window is visible")
    const capture=run("capture",target)
    const {image,width,height,stamp}=capture
    const labels=await recognize(image,width,height,new AbortController().signal)
    const click=name=>{
      assert.ok(labels.some(l=>l.text.toLowerCase().includes(name.toLowerCase())),"Windows browser OCR found "+name)
      const step=localIntent("Click "+name,mergeLabels(labels,capture.controls),"en")
      assert.equal(step.kind,"click","Resolved "+name+" in the merged view")
      run("click",{...target,stamp,x:step.x,y:step.y})
    }
    click("Destination")
    await pause(500)
    const expected="Kyoto 京都 · Ferry 18:30"
    run("type",{...target,stamp,text:expected})
    await pause(450)
    assert.equal(await page.locator("input").inputValue(),expected)
    click("Schedule")
    await pause(400)
    assert.equal(await page.locator("output").textContent(),expected)
    console.log("✓ Native Windows Chrome form received mixed-language text and click")
  } finally {
    await browser.close()
  }
}

test().then(async()=>{
  fixture.kill()
  await browserTest()
}).catch(e=>{console.error(e);process.exitCode=1}).finally(()=>{
  clearTimeout(timeout)
  fixture.kill()
  closeOCR()
})
