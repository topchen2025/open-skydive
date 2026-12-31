const assert = require("node:assert/strict")
const http = require("node:http")
const path = require("node:path")
const {mkdtempSync,rmSync} = require("node:fs")
const {tmpdir} = require("node:os")
const { _electron } = require("playwright")

const profile = mkdtempSync(path.join(tmpdir(),"skydive-test-"))
const received=[]
let pageLoads=0
const site = http.createServer((req,res)=>{
  if(req.url==="/v1/chat/completions"){
    let body=""
    req.on("data",d=>body+=d)
    req.on("end",()=>{
      const request=JSON.parse(body)
      received.push(request)
      const text=request.messages[1].content
      if (Array.isArray(text)) {
        res.writeHead(200,{"Content-Type":"application/json"})
        res.end(JSON.stringify({choices:[{message:{content:"Trip confirmed."}}]}))
        return
      }
      const prompt=text==="OK"?{}:JSON.parse(text)
      const action=prompt.instruction==="Mark the heading and explain" && !prompt.completed?
        {kind:"point",label:prompt.labels[0].id}:{kind:"answer",message:"Test reply"}
      res.writeHead(200,{"Content-Type":"application/json"})
      res.end(JSON.stringify({choices:[{message:{content:JSON.stringify(action)}}]}))
    })
    return
  }
  res.setHeader("Content-Type","text/html; charset=utf-8")
  if (req.url==="/result") {
    pageLoads++
    return setTimeout(()=>res.end("<h1>Trip confirmed</h1>"),1500)
  }
  res.end(`<!doctype html><html><style>
    body{padding:64px;font:22px system-ui} input,button{display:block;font:20px system-ui;padding:12px;margin-block:22px}
  </style><h1>Test tickets</h1><input placeholder="Destination">
    <button onclick="this.textContent=document.querySelector('input').value||'No value'">Search flights</button>
    <a href="/result">Next page</a><p>Do not share this paragraph</p>
    <label for="origin">Depart from</label><input id="origin" value="private input" style="display:inline;padding:4px;margin:0">
    <button style="display:inline;padding:6px;margin:0">Trip details</button>
    <input type="password" value="never include this"><div style="height:420px"></div>
    <button>Bottom button</button><div style="height:360px"></div></html>`)
})

async function test() {
  await new Promise(resolve=>site.listen(0,"127.0.0.1",resolve))
  const address="http://127.0.0.1:"+site.address().port
  const app=await _electron.launch({args:[process.cwd(),"--user-data-dir="+profile,"--lang=en-US"]})
  try {
    const main=await app.firstWindow()
    main.setDefaultTimeout(16000)
    const errors=[]
    main.on("pageerror",e=>errors.push(e.message))
    await main.locator("#plan").waitFor()
    if(await main.locator("html").getAttribute("lang")!=="en") await main.click("#language")
    await main.click("#confirm")
    await main.waitForFunction(()=>document.querySelector("#note").textContent==="Book the ferry")
    assert.equal(await main.innerText("#saveTrip"),"Saved")
    await main.click("#language")
    await main.fill("#input","输入 明天出发")
    await main.press("#input","Enter")
    await main.click("#confirm")
    assert.equal(await main.innerText("#note"),"明天出发")
    await main.click("#language")
    console.log("✓ Offline demo, English / Chinese, click and type")

    // The native resize and the renderer's class change can arrive in either order.
    const originalWidth=await main.evaluate(()=>innerWidth)
    await main.click("#compact")
    await main.waitForFunction(()=>document.body.classList.contains("floating") && innerWidth<600)
    await main.click("#compact")
    await main.waitForFunction(width=>!document.body.classList.contains("floating") && innerWidth===width,originalWidth)
    const overlay=app.waitForEvent("window",{predicate:page=>page.url().includes("annotation.html"),timeout:13000})
    await main.click("#annotate")
    const canvas=await overlay
    await canvas.click("#arrow")
    await canvas.mouse.move(175,155)
    await canvas.mouse.down()
    await canvas.mouse.move(450,275,{steps:6})
    await canvas.mouse.up()
    assert.equal(await canvas.locator("path").count(),1)
    await canvas.click("#undo")
    assert.equal(await canvas.locator("path").count(),0)
    await canvas.click("#done")
    await main.bringToFront()
    console.log("✓ Float, expand, annotate and undo")
    await main.click("#settings")
    await main.selectOption("#provider","custom")
    await main.fill("#model","test-model")
    await main.fill("#url",address+"/v1")
    await main.click("#test")
    await main.waitForFunction(()=>document.querySelector("#configMessage").textContent==="Connection verified")
    await main.click("#preferences .close")
    assert.equal(received.length,1)
    assert.equal(received[0].messages[1].content,"OK")

    const loading=app.waitForEvent("window",{predicate:w=>w.url().includes("browser.html"),timeout:10000})
    await main.click("#site")
    const browser=await loading
    browser.setDefaultTimeout(8000)
    await browser.locator("#existing").waitFor()
    await browser.fill("#address","http://example.com")
    await browser.press("#address","Enter")
    await browser.locator("#error").filter({hasText:"HTTPS"}).waitFor()
    assert.equal(await browser.locator("#address").inputValue(),"http://example.com")
    await browser.fill("#address",address)
    await browser.press("#address","Enter")
    await browser.locator("#share:enabled").waitFor()
    await browser.click("#share")
    await main.locator("#shot").waitFor()
    async function wait(){
      await main.locator("#busy").waitFor({state:"hidden"})
      if(await main.locator("#notice.error").isVisible()) throw Error(await main.innerText("#notice"))
    }
    async function controls(){
      await main.click("#inspect")
      const lines=await main.locator("#records label").allTextContents()
      await main.locator("#review .close").first().click()
      return lines.join("\n")
    }
    async function act(prompt){
      await main.fill("#input",prompt)
      await main.press("#input","Enter")
      await wait()
      await main.click("#confirm")
      await wait()
      await main.waitForTimeout(500)
      await main.bringToFront()
      await main.locator("#shot").waitFor()
      await wait()
    }
    // Re-open before the asynchronous close event of the previous dialog.
    await main.evaluate(()=>{
      for (let i=0;i<3;i++){
        document.querySelector("#inspect").click()
        document.querySelector("#review .close").click()
      }
      document.querySelector("#inspect").click()
    })
    await main.waitForTimeout(120)
    assert.match(await main.innerText("#records"),/Destination/)
    await main.click("#review .close")
    const lines=await controls()
    assert.match(lines,/Destination/)
    assert.match(lines,/Depart from/)
    assert.doesNotMatch(lines,/never include this|private input/)
    await main.click("#inspect")
    await main.fill("#filterTargets","Destination")
    assert.equal(await main.locator("#records .targetRow:visible").count(),1)
    await main.locator("#records .targetRow:visible button").click()
    await main.locator("#confirm:visible").waitFor()
    assert.match(await main.innerText("#headline"),/Destination/)
    await main.click("#cancel")
    await main.fill("#input","Click the text field, then type Barcelona")
    await main.press("#input","Enter")
    await main.locator("#matches button").first().waitFor()
    assert.equal(await main.locator("#matches button").count(),2)
    assert.equal(await main.isVisible("#confirm"),false)
    await main.locator("#matches button").filter({hasText:"Depart from"}).click()
    await main.locator("#confirm:visible").waitFor()
    assert.equal(await main.innerText("#progress"),"1 / 2")
    assert.match(await main.innerText("#headline"),/Depart from/)
    await main.click("#cancel")
    console.log("✓ Visible field labels, target search and duplicate choices preserve the user's task")
    assert.equal(await app.evaluate(({webContents})=>{
      const wc=webContents.getAllWebContents().find(w=>w.getURL().startsWith("http://127.0.0.1"))
      return wc.executeJavaScript("typeof window.sky + ',' + typeof window.browserBar + ',' + typeof require")
    }),"undefined,undefined,undefined")
    await main.selectOption("#mode","text")
    await main.fill("#input","Explain")
    await main.press("#input","Enter")
    await main.bringToFront()
    await main.locator("#records label").filter({hasText:"Do not share"}).locator("input").uncheck()
    assert.equal(received.length,1)
    await main.click("#approve")
    await wait()
    assert.equal(received.length,2)
    assert.doesNotMatch(JSON.stringify(received[1]),/Do not share|never include|image_url/)
    assert.equal(await main.innerText("#detail"),"Test reply")
    console.log("✓ Isolated web page, no form values in labels, explicit text review and exclusion")
    await main.selectOption("#mode","local")
    await main.locator("#shot").click({position:{x:28,y:30}})
    await main.locator("#confirm:visible").waitFor()
    await main.click("#cancel")
    await main.click("#live")
    assert.equal(await main.locator("#live").getAttribute("aria-pressed"),"false")
    assert.match(await main.innerText("#notice"),/lines are excluded/)
    await main.click("#inspect")
    assert.ok(!await main.locator("#records label").filter({hasText:"Do not share"}).locator("input").isChecked())
    await main.click("#all")
    await main.click("#review .close")
    await main.click("#live")
    assert.equal(await main.locator("#live").getAttribute("aria-pressed"),"true")
    await app.evaluate(({webContents})=>{
      const wc=webContents.getAllWebContents().find(w=>w.getURL().startsWith("http://127.0.0.1"))
      return wc.executeJavaScript("document.querySelector('h1').textContent='Live update'")
    })
    await main.bringToFront()
    await main.waitForTimeout(4300)
    assert.match(await controls(),/Live update/)
    assert.equal(await main.locator("#live").getAttribute("aria-pressed"),"false")
    assert.equal(received.length,2)

    async function begin(instruction){
      await main.fill("#input",instruction)
      await main.press("#input","Enter")
      await main.locator("#confirm:visible").waitFor()
    }
    await begin("Click Destination then type Cancelled")
    await main.click("#confirm")
    await main.locator("#headline").filter({hasText:"Cancelled"}).waitFor()
    await main.bringToFront()
    await main.press("#input","Escape")
    assert.ok(!await main.isVisible("#confirm"))
    await begin("Click Destination then type Kyoto 京都 then click Search flights")
    assert.equal(await main.innerText("#progress"),"1 / 3")
    await main.click("#confirm")
    await main.locator("#headline").filter({hasText:"Kyoto 京都"}).waitFor()
    await main.bringToFront()
    assert.equal(await main.innerText("#progress"),"2 / 3")
    await main.click("#confirm")
    await main.locator("#headline").filter({hasText:"Search flights"}).waitFor()
    await main.bringToFront()
    assert.equal(await main.innerText("#progress"),"3 / 3")
    await main.click("#confirm")
    await wait()
    await main.bringToFront()
    assert.match(await main.innerText("#notice"),/Task complete/)
    console.log("✓ Local live view, cancelled sequence and three reviewed steps")
    assert.match(await controls(),/Kyoto 京都/)
    await begin("Scroll down then scroll up")
    if (await main.isVisible("#batch")) {
      await main.check("#automatic")
      await main.click("#confirm")
      await main.locator("#notice").filter({hasText:"Task complete"}).waitFor({timeout:25000})
      await main.bringToFront()
      assert.match(await controls(),/Destination|Live update/)
      console.log("✓ Opt-in local sequence advanced on refreshed frames")
    } else await main.click("#cancel")
    await act("Scroll down")
    assert.match(await controls(),/Bottom button/)
    await act("Scroll up")
    await act("Click Next page")
    assert.match(await controls(),/Trip confirmed/)
    assert.equal(pageLoads,1,"A slow navigation never sends a duplicate click")
    assert.deepEqual(errors,[])
    console.log("✓ Website control: focus, Unicode typing, button, scrolling and navigation")
    await main.selectOption("#mode","text")
    await main.fill("#input","Mark the heading and explain")
    await main.press("#input","Enter")
    await main.click("#approve")
    await main.locator("#confirm:visible").waitFor()
    assert.equal(received.length,3)
    await main.click("#confirm")
    await wait()
    await main.bringToFront()
    await main.locator("#examples button").filter({hasText:"Continue the same task"}).click()
    assert.match(await main.innerText("#summary"),/Previous actions · point/)
    assert.equal(received.length,3,"Continuation always requires a new review")
    await main.click("#approve")
    await wait()
    assert.equal(await main.innerText("#detail"),"Test reply")
    assert.deepEqual(JSON.parse(received[3].messages[1].content).completed,["point"])
    console.log("✓ The next model step only receives reviewed context after an explicit send")
    await main.selectOption("#mode","image")
    await main.fill("#input","What does the image say?")
    await main.press("#input","Enter")
    await main.locator("#imageReview").waitFor()
    assert.equal(received.length,4)
    const reviewed=await main.getAttribute("#imageReview","src")
    assert.match(reviewed,/^data:image\/jpeg;base64,/)
    await main.click("#approve")
    await wait()
    assert.equal(received[4].messages[1].content[0].image_url.url,reviewed)
    assert.equal(JSON.parse(received[4].messages[1].content[1].text).instruction,"What does the image say?")
    assert.equal(await main.innerText("#detail"),"Trip confirmed.")
    assert.equal(await main.isVisible("#confirm"),false)
    await main.selectOption("#mode","local")
    console.log("✓ Image questions send the reviewed frame once and show plain text without offering actions")
    await main.click("#settings")
    await main.click("#controlsTab")
    await main.selectOption("#theme","dark")
    await main.selectOption("#pace","2400")
    await main.selectOption("#speechMode","session")
    await main.fill("#instructions","Explain each step.")
    await main.click("#apply")
    await main.locator("#preferences").waitFor({state:"hidden"})
    assert.equal(await main.locator("html").getAttribute("data-theme"),"dark")
    const saved=await main.evaluate(async()=> (await window.sky.settings()).value.controls)
    assert.equal(saved.pace,2400)
    assert.equal(saved.instructions,"Explain each step.")
    // Test the dictation UI with controlled audio events, never a live microphone.
    await app.evaluate(({ipcMain})=>{
      ipcMain.removeHandler("listen")
      let calls=0
      ipcMain.handle("listen",e=>new Promise(resolve=>{
        if (++calls===1) {
          e.sender.send("event","transcript","Find Trip")
          globalThis.finishDictation=()=>resolve({ok:true,value:"Find Trip confirmed"})
        } else globalThis.cancelDictation=()=>resolve({ok:true,value:"stop"})
      }))
    })
    await main.click("#mic")
    await main.waitForFunction(()=>document.querySelector("#input").value==="Find Trip")
    assert.equal(await main.locator(".box.tentative").count(),1)
    assert.equal(await main.isVisible("#confirm"),false)
    assert.match(await main.innerText("#spokenTarget"),/Trip confirmed/)
    await app.evaluate(()=>globalThis.finishDictation())
    await main.locator("#headline").filter({hasText:"Trip confirmed"}).waitFor()
    assert.equal(await main.isVisible("#confirm"),true)
    assert.equal(await main.locator(".box.tentative").count(),0)
    await app.evaluate(async()=>{
      const until=Date.now()+5000
      while(!globalThis.cancelDictation && Date.now()<until) await new Promise(resolve=>setTimeout(resolve,50))
      globalThis.cancelDictation()
    })
    await main.locator("#voiceBar").waitFor({state:"hidden"})
    assert.equal(await main.isVisible("#confirm"),false)
    assert.equal(received.length,5)
    assert.equal(pageLoads,1)
    console.log("✓ Control preferences, simulated dictation preview and spoken stop")
    if(process.platform==="darwin"){
      await app.evaluate(({ipcMain,shell})=>{
        ipcMain.removeHandler("capture")
        ipcMain.handle("capture",()=>({ok:false,error:"screenPermission"}))
        shell.openExternal=async target=>{globalThis.requestedSettings=target}
      })
      await main.click("#refresh")
      await main.click("#privacySettings")
      assert.match(await app.evaluate(()=>globalThis.requestedSettings),/Privacy_ScreenCapture$/)
      assert.equal(await main.evaluate(async()=> (await window.sky.openPrivacy("other")).ok),false)
      console.log("✓ Permission help opens a fixed preference pane only (simulated)")
    }
  } catch (err) {
    for (const page of app.windows()) console.error(page.url(),(await page.locator("body").innerText()).slice(0,520))
    throw err
  } finally {
    await app.close()
  }
}
test().catch(err=>{ console.error(err);process.exitCode=1 }).finally(()=>{
  site.close()
  rmSync(profile,{recursive:true,force:true,maxRetries:4})
})
