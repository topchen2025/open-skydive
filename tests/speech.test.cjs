const test=require("node:test")
const assert=require("node:assert/strict")
const {once,EventEmitter}=require("node:events")
const {setTimeout:pause}=require("node:timers/promises")
const {Session}=require("../dist/core/session")
const {talk}=require("../dist/core/talk")
const {SpokenTurns,voicePermission}=require("../dist/core/speech")
const {localIntent}=require("../dist/core/intent")

const field={id:1,text:"Search Wikipedia",role:"input",x:.12,y:.16,w:.56,h:.03}
const submit={id:2,text:"Search",role:"button",x:.75,y:.16,w:.1,h:.03}
const labels=[field,submit]

test("Only completed clauses advance. Repeated partials and the final result cannot repeat them",()=>{
  const turns=new SpokenTurns()
  assert.deepEqual(turns.push("点一下搜索框",false),[])
  assert.deepEqual(turns.push("点一下搜索框，然后输入科莫",false),["点一下搜索框"])
  assert.deepEqual(turns.push("点一下搜索框，然后输入科莫湖",false),[])
  assert.deepEqual(turns.push("点一下搜索框，然后输入科莫湖，再点击搜索",false),["输入科莫湖"])
  assert.deepEqual(turns.push("点一下搜索框，然后输入科莫湖，再点击搜索。",true),["点击搜索"])
  assert.deepEqual(turns.push("Click the search box then type Lake Como",false),["Click the search box"])
  assert.deepEqual(turns.push("Click the search box then type Lake Como.",true),["type Lake Como"])
  assert.deepEqual(turns.push("Type “first, then click Send”",true),["Type “first, then click Send”"])
})
test("Search dictation works without punctuation while quoted commands stay literal",()=>{
  const words=new SpokenTurns()
  assert.deepEqual(words.push("点搜索框输入科莫",false),["点一下搜索框"])
  assert.deepEqual(words.push("点搜索框输入科莫湖按回车",false),["输入科莫湖"])
  assert.deepEqual(words.push("点搜索框输入科莫湖按回车键",true),["按回车键"])
  assert.deepEqual(words.push("Click the search box type Lake Como press enter",true),
    ["Click the search box","type Lake Como","press enter"])
  assert.deepEqual(words.push("输入「点搜索框输入上海按回车」",true),["输入「点搜索框输入上海按回车」"])
  assert.deepEqual(words.push("Type “Lake Como press enter”",true),["Type “Lake Como press enter”"])
  assert.deepEqual(words.push("输入停车场",true),["输入停车场"])
})

test("Stop words cut through partial recognition. Revised prefixes cannot approve actions",()=>{
  for (const phrase of ["先别点","等一下","停","停一下","请停","打住","别输","不要点","don't click","停止。","向下滚动，取消","scroll up, stop","Wait!","hold on"]) {
    assert.throws(()=>new SpokenTurns().push(phrase,false),/stopNow/)
  }
  const turns=new SpokenTurns()
  assert.deepEqual(turns.push("scroll up then scroll down",false),["scroll up"])
  assert.throws(()=>turns.push("scroll down then scroll down",true),/changedSpeech/)
  assert.throws(()=>new SpokenTurns().push("a".repeat(501),true),/badText/)
})

test("Only a unique page search field and a short, adjacent query can run by voice",()=>{
  const check=(text,items=labels,prev)=>voicePermission(localIntent(text,items,"en"),text,items,prev)
  assert.equal(check("Click the search box").selected,field)
  assert.equal(check("点击搜索框").selected,field)
  for(const phrase of ["click #1","click Search","click #2","type Paris","type 123456","Search Wikipedia"])
    assert.equal(check(phrase).run,false)
  for(const name of ["Address and search bar","搜索或输入网址","Search password","Search commands"]) {
    const label={...field,text:name}
    assert.equal(voicePermission({kind:"click",label:1},"Click the search box",[label]).run,false)
  }
  assert.equal(check("click search box",[...labels,{...field,id:3}]).run,false)
  assert.equal(check("type Kyoto 京都",labels,field).field,field)
  for (const phrase of ["Type 123456","Type passcode","输入验证码","type https://test.invalid/","type /run","type x; Enter"])
    assert.equal(check(phrase,labels,field).run,false)
  assert.equal(check("Type Kyoto",[{...field,y:.24}],field).run,false)
  assert.equal(check("Type Kyoto",[{...field,text:"Search elsewhere"}],field).run,false)
})

function harness(quiet=async()=>true) {
  const events=new EventEmitter()
  const run=[],updates=[]
  let issued=0,send,feed,mic
  const session=new Session({
    capture:async id=>({target:{id,name:"Test"},token:String(++issued),stamp:"screen",
      labels,width:100,height:100,time:Date.now(),image:"test"}),
    act:async(f,plan,signal,expected)=>{signal.throwIfAborted();run.push([f.token,plan.kind,expected])}
  })
  const outer=new AbortController()
  const pending=signal=>new Promise(resolve=>signal.addEventListener("abort",resolve,{once:true}))
  const result=talk({
    session,target:"window",language:"en",signal:outer.signal,quiet,
    ready:()=>{},update:e=>{updates.push(e.kind);events.emit(e.kind,e)},
    perform:(ticket,expected)=>session.execute(ticket,expected),
    watch:(signal,first)=>{feed=signal;first();return pending(signal)},
    listen:(signal,fn)=>{mic=signal;send=fn;fn({ready:true});return pending(signal)}
  })
  return {run,updates,result,session,outer,feed,mic,heard:(text,final=false)=>send({text,final}),
    next:event=>once(events,event,{signal:AbortSignal.timeout(2200)})}
}

test("A single utterance can act before it ends. Submission remains a separate reviewed step",async()=>{
  const h=harness()
  const focused=h.next("done")
  h.heard("Click the search box then type Lake")
  await focused
  assert.equal(h.mic.aborted,false)
  assert.equal(h.feed.aborted,false)
  assert.deepEqual(h.run,[["1","click",field]])
  const typed=h.next("done")
  h.heard("Click the search box then type Lake Como then click Search")
  await typed
  assert.equal(h.run[1][1],"type")
  assert.deepEqual(h.run[1][2],field)
  h.heard("Click the search box then type Lake Como then click Search",true)
  const review=await h.result
  assert.equal(review.plan.label,2)
  assert.equal(h.mic.aborted,true)
  assert.equal(h.feed.aborted,true)
  assert.equal(h.run.length,2)
  await h.session.execute(review.plan.ticket)
  assert.equal(h.run.length,3)
  await assert.rejects(h.session.execute(review.plan.ticket),/refresh/)
})

test("A short search waits for a complete phrase and cannot press Enter by itself",async()=>{
  const turns=new SpokenTurns()
  assert.deepEqual(turns.push("搜一下科莫",false),[])
  assert.deepEqual(turns.push("帮我搜一下科莫湖。",true),["点击搜索框","输入 科莫湖","按回车"])
  assert.deepEqual(turns.push("输入「搜一下科莫湖」",true),["输入「搜一下科莫湖」"])
  assert.deepEqual(turns.push("点搜索框，输入科莫湖，回车",true),["点一下搜索框","输入科莫湖","按回车"])
  assert.deepEqual(turns.push("再往下滑一点",true),["往下滑一点"])
  const h=harness()
  h.heard("Search for Lake")
  assert.deepEqual(h.run,[])
  h.heard("Search for Lake Como actually search for Varenna",true)
  const review=await h.result
  assert.deepEqual(h.run,[["1","click",field],["2","type",field]])
  assert.equal(review.plan.key,"Enter")
  assert.deepEqual(review.rest,[])
  assert.equal(h.updates.filter(kind=>kind==="corrected").length,1)
  await h.session.execute(review.plan.ticket)
  assert.equal(h.run[2][1],"press")
})

test("Cancel during countdown, mouse takeover and speech correction cannot leak a late action",async()=>{
  for(const kind of ["cancel","stop","takeover","correction"]) {
    let resume
    const h=harness(()=>new Promise(resolve=>resume=resolve))
    const aiming=h.next("aim")
    h.heard("scroll down then scroll up")
    await aiming
    if (kind==="cancel") h.outer.abort()
    if (kind==="stop") h.heard("stop")
    if (kind==="correction") h.heard("scroll up then scroll down",true)
    resume(kind!=="takeover")
    if (kind==="takeover"||kind==="correction") await assert.rejects(h.result,/takeover|changedSpeech/)
    else assert.equal(await h.result,null)
    h.heard("scroll up",true)
    await pause(5)
    assert.deepEqual(h.run,[])
    assert.ok(h.mic.aborted && h.feed.aborted)
  }
})
test("An explicit correction supersedes the queued steps without restarting the microphone",async()=>{
  for(const rewrite of ["Actually, scroll up","不对，向上滚动"]) {
    let calls=0
    const h=harness(async signal=>{
      if (++calls>1) return true
      return new Promise(resolve=>signal.addEventListener("abort",()=>resolve(false),{once:true}))
    })
    let goal=h.next("aim")
    h.heard("Scroll down then scroll down",true)
    assert.equal((await goal)[0].plan.direction,"down")
    goal=h.next("aim")
    const done=h.next("done")
    h.heard(rewrite,false)
    h.heard(rewrite,true)
    assert.equal((await goal)[0].plan.direction,"up")
    await done
    assert.equal(h.updates.filter(k=>k==="corrected").length,1)
    assert.equal(h.mic.aborted,false)
    assert.deepEqual(h.run,[["2","scroll",undefined]])
    h.heard("stop")
    assert.equal(await h.result,null)
  }
})
test("A corrected partial cannot revive the abandoned prefix or inherit a search grant",async()=>{
  const turns=new SpokenTurns()
  turns.push("Scroll up then scroll down",false)
  assert.deepEqual(turns.push("Scroll up then scroll down, actually",false),[])
  assert.throws(()=>turns.push("Scroll up then scroll down",true),/changedSpeech/)
  const h=harness()
  const focused=h.next("done")
  h.heard("Click the search box",true)
  await focused
  h.heard("Actually type Kyoto",true)
  assert.equal((await h.result).plan.kind,"type")
  assert.deepEqual(h.run,[["1","click",field]])
})
test("A review-only step holds the microphone until the rest of the sentence is known",async()=>{
  const h=harness()
  const started=h.next("reading")
  h.heard("Click Search then scroll up")
  await started
  await pause(20)
  assert.equal(h.mic.aborted,false)
  h.heard("Click Search then scroll up then scroll down",true)
  const review=await h.result
  assert.deepEqual(review.rest,["scroll up","scroll down"])
  assert.equal(review.plan.label,2)
  assert.deepEqual(h.run,[])
})
test("Spoken window changes and open-ended questions can only return a draft",async()=>{
  for (const phrase of ["Switch to Route notes then click Arrival","切到行程笔记，然后点击到达地","How does this work?"]) {
    const h=harness()
    h.heard(phrase,true)
    const result=await h.result
    assert.equal(result.plan,undefined)
    assert.equal(h.run.length,0)
    assert.equal(h.mic.aborted,true)
    assert.equal(h.feed.aborted,true)
    if (!phrase.startsWith("How")) assert.equal(result.rest.length,1)
  }
})
