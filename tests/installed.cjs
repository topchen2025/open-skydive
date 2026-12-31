// Exercise the shipping binary and its bundled native helper. Run only with
// an explicit executable path. Chrome and the app both use temporary profiles.
const assert=require("node:assert/strict")
const {randomUUID}=require("node:crypto")
const {mkdtempSync,rmSync}=require("node:fs")
const {tmpdir}=require("node:os")
const path=require("node:path")
const {_electron,chromium}=require("playwright")
const waitForWindows=require("./wait-windows.cjs")

async function check(){
  const executablePath=process.argv[2]
  assert.ok(executablePath && path.isAbsolute(executablePath),"Pass the installed application's absolute path")
  const title="Sky form "+randomUUID().slice(0,8)
  const profile=mkdtempSync(path.join(tmpdir(),"skydive-installed-"))
  let browser,secondBrowser,app
  try {
    browser=await chromium.launch({channel:"chrome",headless:false,args:["--window-size=1024,720"]})
    const page=await browser.newPage({viewport:null})
    await page.setContent(`<!doctype html><title>${title}</title>
      <style>body{padding:52px;background:#fff;color:#111;font:20px Arial}
        input,button{display:block;width:448px;font:28px Arial;padding:16px;margin:32px 0}
        input::placeholder{color:#222}</style>
      <h1>Trip planner</h1><input autocomplete="off" placeholder="Destination">
      <button onclick="document.querySelector('output').textContent=document.querySelector('input').value">Schedule</button>
      <output></output>`)
    await page.bringToFront()
    app=await _electron.launch({executablePath,args:["--user-data-dir="+profile,"--lang=en-US"],timeout:40000})
    assert.equal(await app.evaluate(({app})=>app.isPackaged),true)
    const version=await app.evaluate(({app})=>app.getVersion())
    assert.equal(version,require("../package.json").version)
    const main=await app.firstWindow()
    main.setDefaultTimeout(45000)
    await main.locator("#plan").waitFor()
    if(await main.locator("html").getAttribute("lang")!=="en") await main.click("#language")
    await main.click("#confirm")
    await main.waitForFunction(()=>document.querySelector("#note").textContent==="Book the ferry")
    assert.equal(await main.innerText("#saveTrip"),"Saved")
    console.log("✓ Packaged",version,"started with a fresh profile and ran the offline demo")
    await main.click("#existing")
    const item=main.locator("#windows button").filter({hasText:title})
    await item.waitFor()
    assert.equal(await item.count(),1)
    await item.click()
    const ready=async()=>{
      await main.locator("#busy").waitFor({state:"hidden"})
      if (await main.isVisible("#notice.error")) throw Error(await main.innerText("#notice"))
      await main.locator("#shot").waitFor()
    }
    await ready()
    // Drive the actual native preview while a command is being typed.
    // Force a large visual change so a new JPEG of a static page cannot pass.
    await main.click("#live")
    const dominant=channel=>main.waitForFunction(channel=>{
      const image=document.querySelector("#shot")
      if (!image.complete || !image.naturalWidth) return false
      const canvas=document.createElement("canvas")
      const ctx=canvas.getContext("2d",{willReadFrequently:true})
      ctx.drawImage(image,0,0,32,20)
      const rgb=ctx.getImageData(0,0,32,20).data
      let changed=0
      for (let i=0;i<rgb.length;i+=4) {
        if (rgb[i+channel]>rgb[i+1]+40 && rgb[i+channel]>rgb[i+2-channel]+40) changed++
      }
      return changed>32*20*0.22
    },channel,{timeout:20000})
    await page.evaluate(()=>document.body.style.backgroundColor="#1241ff")
    await dominant(2)
    await main.fill("#input","Find Destination")
    await page.evaluate(()=>document.body.style.backgroundColor="#ff3013")
    await dominant(0)
    assert.equal(await main.inputValue("#input"),"Find Destination")
    await page.evaluate(()=>document.body.style.backgroundColor="white")
    await main.click("#live")
    await ready()
    assert.equal(await main.locator("#live").getAttribute("aria-pressed"),"false")
    assert.equal(await main.isVisible("#confirm"),false)
    console.log("✓ Native preview followed the chosen Chrome window through two color changes while typing")
    const expected="Kyoto 京都 18"
    await main.fill("#input","Click Destination then type "+expected+" then click Schedule")
    await main.press("#input","Enter")
    for(const [index,text] of ["Destination",expected,"Schedule"].entries()){
      await main.locator("#progress").filter({hasText:String(index+1)+" / 3"}).waitFor()
      assert.ok((await main.innerText("#headline")).includes(text))
      await main.bringToFront()
      await main.click("#confirm")
      await ready()
    }
    assert.equal(await page.locator("output").textContent(),expected)
    console.log("✓ Packaged app selected a separate Chrome window and completed a mixed-language form")
    // Both inputs are ordinary fields. The second one must never receive
    // text or a confirmation key that was previewed for the first.
    await page.evaluate(()=>{
      const first=document.querySelector("input")
      first.value=""
      const other=first.cloneNode()
      other.placeholder="Origin"
      other.onkeydown=e=>{document.querySelector("output").textContent=e.key}
      document.querySelector("output").textContent=""
      first.after(other)
    })
    for (const instruction of ["type Kyoto","press Enter"]) {
      await main.bringToFront()
      await main.click("#refresh")
      await ready()
      await main.fill("#input","Click Destination then "+instruction)
      await main.press("#input","Enter")
      await main.click("#confirm")
      await main.locator("#progress").filter({hasText:"2 / 2"}).waitFor()
      await main.bringToFront()
      assert.equal(await page.evaluate(()=>document.activeElement.placeholder),"Destination")
      await page.evaluate(()=>document.querySelectorAll("input")[1].focus())
      await main.click("#confirm")
      await main.locator("#notice.error").filter({hasText:"window changed"}).waitFor()
      assert.deepEqual(await page.evaluate(()=>Array.from(document.querySelectorAll("input,output"),e=>e.value)),["","",""])
    }
    await page.evaluate(()=>document.querySelectorAll("input")[1].remove())
    console.log("✓ A changed input focus cancelled both typing and Enter in Chrome")

    // Use an empty password field on the same disposable fixture.
    await page.bringToFront()
    await page.evaluate(()=>{
      const field=document.querySelector("input")
      field.value=""
      field.type="password"
      field.placeholder="Protected field"
      field.focus()
    })
    await main.bringToFront()
    await main.click("#refresh")
    await ready()
    await main.fill("#input","Type sample")
    await main.press("#input","Enter")
    await main.click("#confirm")
    await main.locator("#notice.error").waitFor()
    assert.match(await main.innerText("#notice"),/non-password field/)
    assert.equal(await page.locator("input").inputValue(),"")
    await main.click("#refresh")
    await ready()
    await main.fill("#input","Press Enter")
    await main.press("#input","Enter")
    await main.click("#confirm")
    await main.locator("#notice.error").waitFor()
    assert.match(await main.innerText("#notice"),/non-password field/)
    assert.equal(await page.locator("input").inputValue(),"")
    console.log("✓ Protected field stayed empty and rejected Enter")

    // Inject just the recognizer's incremental hypotheses in this temporary
    // process. Do not open a device, ask for speech access or transmit audio.
    // The live preview, OCR, foreground checks and native input are real.
    await app.evaluate(()=>{
      const drivers=Object.values(process.getBuiltinModule("module")._cache)
        .find(m=>m.exports?.Desktop?.prototype?.talk)
      if (!drivers) throw Error("Desktop bridge not loaded")
      drivers.exports.Desktop.prototype.talk=async(_language,signal,hear)=>new Promise(resolve=>{
        globalThis.emitPhrase=hear
        signal.addEventListener("abort",()=>{globalThis.emitPhrase=null;resolve()},{once:true})
        hear({ready:true})
      })
    })
    const say=(text,final=false)=>app.evaluate((_,event)=>globalThis.emitPhrase(event),{text,final})
    const start=async()=>{
      await main.bringToFront()
      await main.click("#refresh")
      await ready()
      await main.click("#talk")
      await main.click("#startTalk")
      await main.locator("#spokenTarget").filter({hasText:"Say a short instruction"}).waitFor()
    }
    const done=async n=>{
      await main.waitForFunction(n=>document.querySelectorAll("#voiceLog > div:not(.pending)").length>=n ||
        !document.body.classList.contains("talking"),n,{timeout:20000})
      assert.equal(await main.isVisible("#heard"),true,await main.innerText("#notice"))
    }
    await page.evaluate(()=>{
      const field=document.querySelector("input")
      field.type="search"
      field.placeholder="Search Wikipedia"
      field.setAttribute("aria-label","Search Wikipedia")
      field.blur()
      document.querySelector("output").textContent=""
      document.querySelector("button").textContent="Search"
    })
    await start()
    const first="Click the search box then type Lake"
    const phrase=first+" Como then click Search"
    await say(first)
    await done(1)
    assert.equal(await page.evaluate(()=>document.activeElement===document.querySelector("input")),true)
    assert.equal(await page.locator("input").inputValue(),"")
    await say(phrase)
    await done(2)
    assert.equal(await page.locator("input").inputValue(),"Lake Como")
    await say(phrase,true)
    await main.locator("#headline").filter({hasText:"Search"}).waitFor()
    assert.equal(await main.isVisible("#heard"),false)
    assert.equal(await page.locator("output").textContent(),"")
    await main.bringToFront()
    await main.click("#confirm")
    await ready()
    assert.equal(await page.locator("output").textContent(),"Lake Como")
    console.log("✓ Simulated speech, real Chrome input before the final transcript and manual submission")
    await page.evaluate(()=>{document.querySelector("input").value="";document.querySelector("button").focus()})
    await start()
    await say(first)
    await done(1)
    await page.evaluate(()=>document.querySelector("button").focus())
    await say(first+" Como",true)
    await main.locator("#notice.error").waitFor()
    assert.equal(await page.locator("input").inputValue(),"")
    assert.equal(await main.isVisible("#heard"),false)
    assert.equal(await main.isVisible("#shot"),false)
    console.log("✓ Losing search focus cancelled the insertion and cleared the stale frame")
    await start()
    await say("Click the search box",true)
    await main.locator("#spokenTarget").filter({hasText:"About to run"}).waitFor()
    await say("Stop")
    await main.locator("#notice").filter({hasText:"Stopped"}).waitFor()
    await main.waitForTimeout(1700)
    assert.equal(await page.evaluate(()=>document.activeElement===document.querySelector("input")),false)
    assert.equal(await main.isVisible("#confirm"),false)
    assert.equal(await main.isVisible("#shot"),false)
    assert.equal(await app.evaluate(()=>globalThis.emitPhrase),null)
    await main.fill("#input","Find Trip planner")
    await main.press("#input","Enter")
    await main.locator("#confirm:visible").waitFor()
    await main.click("#cancel")
    console.log("✓ Speech stopped a pending action. The next command used a new still")
    await start()
    await say("点击搜索框输入科莫湖按回车")
    await main.locator("#spokenTarget").filter({hasText:"About to run"}).waitFor()
    await main.fill("#input","Find Trip planner")
    await main.locator("#heard").waitFor({state:"hidden"})
    await main.waitForTimeout(1600)
    assert.equal(await main.inputValue("#input"),"Find Trip planner")
    assert.equal(await main.isVisible("#shot"),false)
    assert.equal(await page.locator("input").inputValue(),"")
    assert.equal(await app.evaluate(()=>globalThis.emitPhrase),null)
    await main.press("#input","Enter")
    await main.locator("#confirm:visible").waitFor()
    await main.click("#cancel")
    console.log("✓ Typing took over during a spoken command and preserved the new draft")

    // A switch is a deliberate choice of an existing window, even if the
    // requested title has only one match. The command text never selects it.
    const otherTitle="Route notes "+randomUUID().slice(0,8)
    // Two contexts can share a top-level browser window on Windows. Start
    // two independent instances and wait for both OS titles before switching.
    secondBrowser=await chromium.launch({channel:"chrome",headless:false,args:["--window-size=980,700"]})
    const other=await secondBrowser.newPage({viewport:null})
    await other.setContent(`<!doctype html><title>${otherTitle}</title>
      <style>body{padding:60px;font:22px Arial}input{width:360px;padding:18px;font:28px Arial}</style>
      <h1>Route notes</h1><form onsubmit="event.preventDefault();document.querySelector('output').textContent+=this.querySelector('input').value">
      <input autocomplete="off" placeholder="Arrival" aria-label="Arrival"></form><output></output>`)
    await other.bringToFront()
    await main.bringToFront()
    await waitForWindows(main,title,otherTitle)
    const change="Switch to "+otherTitle+" then click Arrival then type Zurich then press Enter then switch to previous window then find Trip planner"
    await main.fill("#input",change)
    await main.press("#input","Enter")
    await main.locator("#picker").waitFor()
    assert.equal(await main.inputValue("#filter"),otherTitle)
    assert.equal(await main.locator("#windows button").count(),1)
    await main.click("#refreshWindows")
    await main.locator("#windows button").filter({hasText:otherTitle}).waitFor()
    assert.equal(await main.inputValue("#filter"),otherTitle)
    assert.equal(await main.locator("#windows button").count(),1)
    assert.equal(await other.locator("input").inputValue(),"")
    await main.click("#picker .close")
    await main.waitForFunction(text=>document.querySelector("#input").value===text,change)
    await main.press("#input","Enter")
    await main.locator("#windows button").filter({hasText:otherTitle}).click()
    for (const [index,term] of ["Arrival","Zurich","Enter"].entries()) {
      await main.locator("#progress").filter({hasText:(index+2)+" / 6"}).waitFor()
      assert.match(await main.innerText("#headline"),new RegExp(term))
      assert.equal(await other.locator("output").textContent(),"")
      await main.bringToFront()
      await main.click("#confirm")
    }
    await main.locator("#picker").waitFor()
    assert.equal(await other.locator("input").inputValue(),"Zurich")
    assert.equal(await other.locator("output").textContent(),"Zurich")
    assert.ok((await main.inputValue("#filter")).includes(title))
    await main.locator("#windows button").filter({hasText:title}).click()
    await main.locator("#progress").filter({hasText:"6 / 6"}).waitFor()
    assert.match(await main.innerText("#headline"),/Trip planner/i)
    assert.equal(await page.locator("input").inputValue(),"")
    assert.equal(await page.locator("output").textContent(),"Lake Como")
    await main.bringToFront()
    await main.click("#cancel")
    console.log("✓ Two separate windows in one local task. Reviewed Enter submitted exactly once")
    await start()
    await page.close()
    await main.locator("#notice.error").filter({hasText:"Window unavailable"}).waitFor()
    assert.equal(await main.isEnabled("#input"),false)
    assert.equal(await main.isVisible("#shot"),false)
    assert.equal(await main.isVisible("#talk"),false)
    assert.equal(await app.evaluate(()=>globalThis.emitPhrase),null)
    assert.equal(await other.locator("output").textContent(),"Zurich")
    console.log("✓ Closing the selected window stopped voice control and required a fresh selection")

  } finally {
    if (app) await app.close()
    if (secondBrowser) await secondBrowser.close()
    if (browser) await browser.close()
    rmSync(profile,{recursive:true,force:true,maxRetries:5})
  }
}
check().catch(error=>{console.error(error);process.exitCode=1})
