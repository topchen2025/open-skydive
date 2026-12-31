const {setTimeout:pause}=require("node:timers/promises")

// Launching a browser page or an AppKit process does not mean its title is
// visible to the OS yet. Poll only discovery, without replaying any action.
// Playwright's waitForFunction treats an unresolved Promise as a match.
module.exports=async function waitForWindows(main,...titles) {
  const limit=Date.now()+20000
  do {
    const ready=await main.evaluate(async names=>{
      const result=await window.sky.targets()
      if (!result.ok) throw Error(result.error)
      const ids=names.map(name=>result.value.find(w=>w.name.includes(name))?.id)
      return ids.every(Boolean) && new Set(ids).size===names.length
    },titles)
    if (ready) return
    await pause(300)
  } while (Date.now()<limit)
  throw Error("Timed out waiting for distinct test windows: "+titles.join(", "))
}
