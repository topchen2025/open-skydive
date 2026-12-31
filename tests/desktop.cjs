const assert = require("node:assert/strict")
const http = require("node:http")
const path = require("node:path")
const {mkdtempSync,rmSync} = require("node:fs")
const {tmpdir} = require("node:os")
const { _electron } = require("playwright")

const profile = mkdtempSync(path.join(tmpdir(),"skydive-test-"))
const received=[]
const site = http.createServer((req,res)=>{
  if(req.url==="/v1/chat/completions"){
    let body=""
    req.on("data",d=>body+=d)
    req.on("end",()=>{
      received.push(JSON.parse(body))
      res.writeHead(200,{"Content-Type":"application/json"})
      res.end(JSON.stringify({choices:[{message:{content:JSON.stringify({kind:"answer",message:"Test reply"})}}]}))
    })
    return
  }
  res.setHeader("Content-Type","text/html; charset=utf-8")
  if (req.url==="/result") return res.end("<h1>Trip confirmed</h1>")
  res.end(`<!doctype html><html><style>
    body{padding:64px;font:22px system-ui} input,button{display:block;font:20px system-ui;padding:12px;margin-block:22px}
  </style><h1>Test tickets</h1><input placeholder="Destination">
    <button onclick="this.textContent=document.querySelector('input').value||'No value'">Search flights</button>
    <a href="/result">Next page</a><p>Do not share this paragraph</p>
    <input type="password" value="never include this"><div style="height:420px"></div>
    <button>Bottom button</button><div style="height:360px"></div></html>`)
})

async function test() {
  await new Promise(resolve=>site.listen(0,"127.0.0.1",resolve))
  const address="http://127.0.0.1:"+site.address().port
  const app=await _electron.launch({args:[process.cwd(),"--user-data-dir="+profile,"--lang=en-US"]})
  try {
    const main=await app.firstWindow()
    main.setDefaultTimeout(9000)
    const errors=[]
    main.on("pageerror",e=>errors.push(e.message))
    await main.locator("#plan").waitFor()
    if(await main.locator("html").getAttribute("lang")!=="en") await main.click("#language")
    await main.click("#confirm")
    assert.equal(await main.innerText("#saveTrip"),"Saved")
    await main.click("#language")
    await main.fill("#input","输入 明天出发")
    await main.press("#input","Enter")
    await main.click("#confirm")
    assert.equal(await main.innerText("#note"),"明天出发")
    await main.click("#language")
    console.log("✓ Offline demo, English / Chinese, click and type")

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
    const lines=await controls()
    assert.match(lines,/Destination/)
    assert.doesNotMatch(lines,/never include this/)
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
    await act("Click Destination")
    await act("Type Kyoto 京都")
    await act("Click Search flights")
    assert.match(await controls(),/Kyoto 京都/)
    await act("Scroll down")
    assert.match(await controls(),/Bottom button/)
    await act("Scroll up")
    await act("Click Next page")
    assert.match(await controls(),/Trip confirmed/)
    assert.deepEqual(errors,[])
    console.log("✓ Website control: focus, Unicode typing, button, scrolling and navigation")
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
