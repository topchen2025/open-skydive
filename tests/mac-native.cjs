// Optional, interactive macOS regression. Requires Screen Recording and
// Accessibility. Use the development app or pass the packaged executable.
const assert=require("node:assert/strict")
const {spawn,execFileSync}=require("node:child_process")
const {randomUUID}=require("node:crypto")
const {mkdtempSync,rmSync}=require("node:fs")
const {tmpdir}=require("node:os")
const path=require("node:path")
const {createInterface}=require("node:readline")
const {setTimeout:pause}=require("node:timers/promises")
const {_electron}=require("playwright")
const waitForWindows=require("./wait-windows.cjs")

async function test(){
  assert.equal(process.platform,"darwin")
  const entry=process.argv[2]
  if (entry) assert.ok(path.isAbsolute(entry))
  const temp=mkdtempSync(path.join(tmpdir(),"skydive-appkit-"))
  const binary=path.join(temp,"Journey")
  const token=randomUUID().slice(0,8)
  const lines=[]
  let fixture,app
  try {
    execFileSync("xcrun",["swiftc",path.join(__dirname,"window.swift"),"-o",binary])
    const reply=async()=>{
      for(let i=0;i<100 && !lines.length;i++) await pause(50)
      assert.ok(lines.length,"The test application did not respond")
      return lines.shift()
    }
    app=await _electron.launch({
      ...(entry?{executablePath:entry}:{}),
      args:[...(entry?[]:[path.resolve(__dirname,"..")]),"--user-data-dir="+path.join(temp,"profile"),"--lang=zh-CN"],
      timeout:45000
    })
    const main=await app.firstWindow()
    main.setDefaultTimeout(25000)
    await main.locator("#plan").waitFor()
    if(await main.locator("html").getAttribute("lang")!=="zh-CN") await main.click("#language")
    await main.click("#existing")
    const item=main.locator("#windows button").filter({hasText:"Journey "+token})
    await main.fill("#filter","Journey "+token)
    assert.equal(await item.count(),0)
    fixture=spawn(binary,[token],{stdio:["pipe","pipe","inherit"]})
    createInterface({input:fixture.stdout}).on("line",line=>lines.push(line))
    await waitForWindows(main,"Journey "+token)
    await main.bringToFront()
    await main.click("#refreshWindows")
    await item.waitFor()
    assert.equal(await main.inputValue("#filter"),"Journey "+token)
    console.log("✓ The open picker found a newly launched app without losing the filter")
    assert.equal(await item.count(),1)
    await item.click()
    await main.locator("#shot").waitFor()
    const steps=["Destination","京都 Kyoto","Hotel","云上酒店 18:30","Schedule","Review"]
    await main.fill("#input","点击 Destination，然后输入京都 Kyoto，再点击 Hotel，再输入云上酒店 18:30，再点击 Schedule，最后点击 Review")
    await main.press("#input","Enter")
    for(const [index,part] of steps.entries()){
      await main.locator("#progress").filter({hasText:String(index+1)+" / 6"}).waitFor()
      assert.ok((await main.innerText("#headline")).includes(part))
      await main.bringToFront()
      await main.click("#confirm")
      await main.locator("#busy").waitFor({state:"hidden"})
      if(await main.isVisible("#notice.error")) throw Error(await main.innerText("#notice"))
    }
    assert.deepEqual(JSON.parse(await reply()),{appkit:steps[1],webkit:steps[3]})
    console.log("✓ Six Chinese instructions crossed AppKit and WKWebView and preserved both values")

    await main.bringToFront()
    await main.fill("#input","点击 Review")
    await main.press("#input","Enter")
    await main.locator("#confirm").waitFor()
    fixture.stdin.write("cover\n")
    assert.equal(await reply(),"changed")
    await pause(400)
    await main.click("#confirm")
    await main.locator("#notice.error").waitFor()
    assert.match(await main.innerText("#notice"),/窗口已变化/)
    assert.equal(lines.length,0)
    console.log("✓ Replacing controls in the same window still invalidates a pending click")
  } finally {
    if (fixture) fixture.kill()
    if (app) await app.close()
    rmSync(temp,{recursive:true,force:true,maxRetries:5})
  }
}
test().catch(error=>{console.error(error);process.exitCode=1})
