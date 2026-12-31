// Exercise the shipping binary and its bundled native helper. Run only with
// an explicit executable path. Chrome and the app both use temporary profiles.
const assert=require("node:assert/strict")
const {randomUUID}=require("node:crypto")
const {mkdtempSync,rmSync}=require("node:fs")
const {tmpdir}=require("node:os")
const path=require("node:path")
const {_electron,chromium}=require("playwright")

async function check(){
  const executablePath=process.argv[2]
  assert.ok(executablePath && path.isAbsolute(executablePath),"Pass the installed application's absolute path")
  const title="Sky form "+randomUUID().slice(0,8)
  const profile=mkdtempSync(path.join(tmpdir(),"skydive-installed-"))
  let browser,app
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
    console.log("✓ Protected field stayed empty")
  } finally {
    if (app) await app.close()
    if (browser) await browser.close()
    rmSync(profile,{recursive:true,force:true,maxRetries:5})
  }
}
check().catch(error=>{console.error(error);process.exitCode=1})
