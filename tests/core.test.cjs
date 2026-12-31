const test=require("node:test")
const assert=require("node:assert/strict")
const {Session}=require("../dist/core/session")
const {cleanLabels,localIntent,parseIntent,validText}=require("../dist/core/intent")
const {unchanged,verifyPage}=require("../dist/core/guard")
const {webAddress}=require("../dist/core/address")
const {validate,requestFor,responseText,providers,complete,modelNames,listModels}=require("../dist/core/providers")
const http=require("node:http")

const labels=cleanLabels(["Downloads","个人中心","Settings","Settings"].map((text,i)=>
  ({text,x:0.1+i*0.2,y:0.2,w:0.14,h:0.1})))
const frame={labels,foreground:true,focused:{x:.1,y:.2,w:.3,h:.04},stamp:"local metadata",token:"once",time:1000,image:"aW1hZ2U=",width:100,height:80,
  target:{name:"private title",id:"1:1"}}
const query={token:frame.token,instruction:"Click Downloads",sharing:"text",omit:[]}
function session(clock=()=>2000){
  const calls=[]
  const worker=new Session({capture:async()=>frame,act:async(_,step)=>calls.push(step)},clock)
  return {worker,calls}
}
const click=async()=>'{"kind":"click","label":1}'

test("English and Chinese commands resolve only visible labels",()=>{
  assert.equal(localIntent("Click downloads",labels,"en").label,1)
  assert.equal(localIntent("点击 个人中心。",labels,"zh").label,2)
  assert.equal(localIntent("指向 #2",labels,"zh").kind,"point")
  assert.equal(localIntent("Find Downloads",labels,"en").kind,"point")
  assert.equal(localIntent("scroll up",labels,"en").direction,"up")
  assert.equal(localIntent("向下滚动",labels,"zh").direction,"down")
  assert.equal(localIntent("输入 明天出发！",labels,"zh").text,"明天出发！")
  assert.match(localIntent("click Settings",labels,"en").message,/#3/)
  assert.throws(()=>localIntent("click #600",labels,"en"),/noMatch/)
})
test("Invalid ranges and overlong input fail closed",()=>{
  assert.equal(cleanLabels([{text:"OK",x:0.9,w:0.4,y:0.2,h:0.2}]).length,0)
  for (const value of [null,"",123,"\r","\t","one\ntwo","a".repeat(501),"\u202e"])
    assert.equal(validText(value),false)
  assert.equal(validText("a".repeat(500)),true)
})
test("Only one constrained UI proposal per response",()=>{
  for(const raw of ["html","{}","null",'[{"kind":"click","label":1}]',
    '{"kind":"click","label":100}', '{"kind":"click","x":-1,"y":0.1}',
    '{"kind":"type","text":"press\\nreturn"}','{"kind":"shell","text":"no"}',
    '{"kind":"click","label":"1"}','{"kind":"scroll","direction":"left"}'])
    assert.throws(()=>parseIntent(raw,labels,"image"),/invalidPlan/)
  assert.equal(parseIntent('```json\n{"kind":"point","label":1}\n```',labels,"text").label,1)
  const raw='{"kind":"click","x":0.7,"y":0.5}'
  assert.throws(()=>parseIntent(raw,labels,"text"))
  assert.equal(parseIntent(raw,labels,"image").x,0.7)
})
test("A plain answer to a screen question cannot authorize an action",async()=>{
  const {worker,calls}=session()
  await worker.capture("1:1")
  for(const [instruction,text] of [
    ["What color is this?","Blue."],["总结当前窗口","画面中有一个红色的圆。"],
    ["How do I download this?","Click Downloads"]
  ]){
    const plan=await worker.plan({...query,instruction,sharing:"image"},"en",async()=>text)
    assert.equal(plan.kind,"answer")
    assert.equal(plan.message,text)
    await assert.rejects(worker.execute(plan.ticket),/refresh/)
  }
  for(const text of ['{"kind":"click"', 'Click {"label":1}', '<b>blue</b>', ""]){
    await assert.rejects(worker.plan({...query,instruction:"What color?"},"en",async()=>text),/invalidPlan/)
  }
  await assert.rejects(worker.plan(query,"en",async()=>"Click Downloads"),/invalidPlan/)
  await assert.rejects(worker.plan({...query,instruction:"Type what?"},"en",async()=>"some text"),/invalidPlan/)
  assert.equal(calls.length,0)
})
test("Spoken follow-ups can begin a new instruction without creating an empty step",()=>{
  assert.deepEqual(splitCommands("然后点一下搜索，再输入科莫湖"),["点一下搜索","输入科莫湖"])
  assert.deepEqual(splitCommands("再往上滚两次"),["往上滚","往上滚"])
  assert.deepEqual(splitCommands("Then, scroll down a little"),["scroll down a little"])
  assert.deepEqual(splitCommands("再见"),["再见"])
  assert.deepEqual(splitCommands("输入「然后点击，再按回车」"),["输入「然后点击，再按回车」"])
  assert.throws(()=>splitCommands("；点击目的地"),/badText/)
})
test("An explicit role distinguishes a button from a field. Location questions only point",()=>{
  for(const [name,where,click] of [["搜索","找一下搜索按钮在哪里","点击搜索按钮"],
    ["Search","Where is the Search button?","Click the Search button"]]) {
    const same=[{...labels[0],text:name,role:"input"},{...labels[1],text:name,role:"button"}]
    assert.equal(localIntent(where,same,"en").label,2)
    assert.equal(localIntent(where,same,"en").kind,"point")
    assert.equal(localIntent(click,same,"en").label,2)
    assert.equal(localIntent("Click "+name,same,"en").kind,"answer")
  }
})
test("Scroll distance comes from the actual request, including when using a small model",async()=>{
  for (const [instruction,direction,distance] of [
    ["再往上翻一页","up","page"],["向下滑一点","down","small"],
    ["Scroll back up a bit","up","small"],["Then scroll down one page","down","page"],
    ["向上滚动","up",undefined]
  ]) {
    const local=localIntent(splitCommands(instruction)[0],labels,"zh")
    assert.deepEqual([local.direction,local.distance],[direction,distance])
    const {worker}=session()
    await worker.capture("1:1")
    const model=async()=>JSON.stringify({kind:"scroll",direction,distance:"large"})
    const plan=await worker.plan({...query,instruction},"zh",model)
    assert.deepEqual([plan.direction,plan.distance],[direction,distance])
    await assert.rejects(worker.plan({...query,instruction},"zh",click),/mismatch/)
  }
  assert.throws(()=>localIntent("不要向下滚动",labels,"zh"),/noMatch/)
  assert.throws(()=>localIntent("Scroll up and click",labels,"en"),/noMatch/)
})

test("Captures and proposals are single-use and separate from execution",async()=>{
  const {worker,calls}=session()
  const view=await worker.capture("1:1")
  assert.equal(view.stamp,undefined)
  assert.equal(view.foreground,undefined)
  assert.equal("focused" in view,false)
  const proposal=await worker.plan({...query,sharing:"local"},"en",async()=>assert.fail())
  assert.equal(calls.length,0)
  await worker.execute(proposal.ticket)
  assert.equal(calls.length,1)
  await assert.rejects(worker.execute(proposal.ticket),/refresh/)
  await assert.rejects(worker.plan(query,"en",click),/refresh/)
})
test("Live previews keep activation and window identity checks in the driver",async()=>{
  const calls=[]
  const worker=new Session({
    capture:async()=>frame,
    act:async state=>calls.push([state.foreground,state.stamp,state.focused])
  },()=>2000)
  await worker.capture("1:1")
  const view=await worker.observe(frame.token)
  assert.equal("foreground" in view,false)
  assert.equal("focused" in view,false)
  assert.equal("stamp" in view,false)
  const plan=await worker.plan({...query,sharing:"local"},"en",click)
  await worker.execute(plan.ticket)
  assert.deepEqual(calls,[[true,frame.stamp,frame.focused]])
})
test("Expired and canceled requests cannot act",async()=>{
  const {worker,calls}=session(()=>121001)
  await worker.capture("1:1")
  const proposal=await worker.plan(query,"en",click)
  await assert.rejects(worker.execute(proposal.ticket),/refresh/)
  const pending=worker.plan(query,"en",click)
  worker.cancel(true)
  await assert.rejects(pending,{name:"AbortError"})
  assert.equal(calls.length,0)
})
test("A model cannot replace the requested button, ID, direction or draft",async()=>{
  const {worker,calls}=session()
  await worker.capture("1:1")
  for(const [instruction,reply] of [
    ["Click Downloads",{kind:"click",label:2}],["点击 #2",{kind:"click",label:1}],
    ["Find Downloads",{kind:"click",label:1}],["Type cat",{kind:"type",text:"dog"}],
    ["Scroll down",{kind:"scroll",direction:"up"}]
  ]) {
    await assert.rejects(worker.plan({...query,instruction},"en",async()=>JSON.stringify(reply)),/mismatch/)
  }
  assert.equal(calls.length,0)
})
test("Text requests contain no image, titles, excluded labels or window IDs",async()=>{
  const {worker}=session()
  await worker.capture("1:1")
  await worker.plan({...query,omit:[2]},"en",async prompt=>{
    assert.equal(prompt.image,undefined)
    assert.doesNotMatch(JSON.stringify(prompt),/个人中心|1:1|private title|aW1hZ2U=/)
    return click()
  })
  await assert.rejects(worker.plan({...query,omit:[1]},"en",click),/invalidPlan/)
  await assert.rejects(worker.plan({...query,sharing:"image",omit:[2]},"en",click),/hidden/)
  await worker.plan({...query,sharing:"image"},"zh",async prompt=>{
    assert.equal(prompt.image,frame.image)
    return click()
  })
})
test("A replacement prompt invalidates the previous confirmation",async()=>{
  const {worker,calls}=session()
  await worker.capture("1:1")
  const p=await worker.plan(query,"en",click)
  await worker.plan(query,"zh",async()=>'{"kind":"answer","message":"Done"}')
  await assert.rejects(worker.execute(p.ticket),/refresh/)
  assert.equal(calls.length,0)
})
test("A stale target or different page fails, unrelated animation can pass",()=>{
  const image=Buffer.alloc(128*80*4), other=Buffer.from(image)
  const action={kind:"click",x:0.5,y:0.5,label:1}
  assert.equal(unchanged(image,other,action),true)
  other.fill(255,0,128*10*4)
  assert.equal(unchanged(image,other,action),false)
  assert.equal(unchanged(image,other,action,true),true)
  other.fill(255,128*40*4,128*41*4)
  assert.equal(unchanged(image,other,action,true),false)
  const stamp=(page,targets)=>JSON.stringify({page,targets})
  const before=stamp("a",[["Downloads","/downloads"],"one"])
  assert.equal(verifyPage(before,stamp("a",["two",["Downloads","/downloads"]]),action),true)
  assert.equal(verifyPage(before,stamp("a",[["Downloads","/changed"]]),action),false)
  assert.equal(verifyPage(before,stamp("b",[["Downloads","/downloads"]]),action),false)
})
test("Website navigation permits HTTPS and loopback development servers",()=>{
  for (const value of ["https://www.python.org/","http://127.0.0.1:5173/","http://[::1]/"])
    assert.equal(webAddress(value),value)
  for (const value of ["file:///Applications","http://example.org","javascript:noop","https://user:pass@host/",""])
    assert.equal(webAddress(value),undefined)
})
test("Provider URLs reject credentials, external cleartext and local profile redirects",()=>{
  const provider=providers.find(p=>p.id==="ollama")
  for (const endpoint of ["https://example.org","http://192.168.1.2","http://secret@localhost","http://localhost/?key=k"])
    assert.throws(()=>validate({...provider,endpoint}),/badProfile/)
  assert.equal(validate({...provider,endpoint:"http://localhost:11434/v1/"}).endpoint,"http://localhost:11434/v1")
})
for(const p of providers) test(p.id+" request and response contract",()=>{
  const provider=p.id==="custom"?validate({...p,endpoint:"https://test.invalid/v1",model:"m"}):validate(p)
  const message={system:"rules",user:"words",image:p.vision?"eHg=":undefined}
  const {body,url,headers}=requestFor(provider,"key",message)
  assert.match(JSON.stringify(body),/words/)
  assert.equal(JSON.stringify(body).includes("eHg="),p.vision)
  if (!p.vision) assert.throws(()=>requestFor(provider,"key",{...message,image:"a"}),/noVision/)
  else {
    const parts=p.protocol==="anthropic"?body.messages[0].content:
      p.protocol==="gemini"?body.contents[0].parts:body.messages[1].content
    assert.equal(parts.length,2)
    assert.match(JSON.stringify(parts[0]),/eHg=/)
    assert.equal(parts[1].text,"words")
    const textOnly=requestFor(provider,"key",{system:"rules",user:"words"}).body
    assert.doesNotMatch(JSON.stringify(textOnly),/image_url|inlineData|image\/jpeg/)
  }
  if (p.protocol==="anthropic") {
    assert.ok(url.endsWith("/messages"))
    assert.equal(headers["x-api-key"],"key")
    assert.equal(responseText(p.protocol,{content:[{type:"text",text:"ok"}]}),"ok")
  } else if (p.protocol==="gemini") {
    assert.ok(url.endsWith(":generateContent"))
    assert.equal(headers["x-goog-api-key"],"key")
    assert.equal(responseText(p.protocol,{candidates:[{content:{parts:[{text:"ok"}]}}]}),"ok")
  } else {
    assert.ok(url.endsWith("/chat/completions"))
    assert.equal(headers.Authorization,"Bearer key")
    assert.equal(responseText(p.protocol,{choices:[{message:{content:"ok"}}]}),"ok")
  }
})
test("Network failures are bounded and a redirect cannot forward credentials",async()=>{
  const seen=[]
  const server=http.createServer((req,res)=>{
    seen.push(req.url)
    if (req.url.startsWith("/go/")) res.writeHead(307,{location:"/next"})
    else if (req.url.startsWith("/bad/")) res.writeHead(401)
    else res.writeHead(200)
    res.end("not JSON")
  })
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve))
  try {
    for(const [route,code] of [["go",/network/],["bad",/unauthorized/],["ok",/badResponse/]]){
      const p=validate({id:"custom",model:"test",endpoint:"http://127.0.0.1:"+server.address().port+"/"+route})
      await assert.rejects(complete(p,"fixture",{system:"hi",user:"hi"},new AbortController().signal),code)
    }
    assert.equal(seen.length,3)
  } finally { server.close() }
})

test("Manual target previews must belong to the active window and still require confirmation",async()=>{
  const {worker,calls}=session()
  const snapshot=await worker.capture("1:1")
  assert.throws(()=>worker.selectPoint("stale",0.2,0.3),/refresh/)
  for (const value of [-1,0,Infinity,NaN,"0.5",1,2]) {
    assert.throws(()=>worker.selectPoint(snapshot.token,value,0.4),/refresh/)
    assert.throws(()=>worker.selectPoint(snapshot.token,0.4,value),/refresh/)
  }
  const preview=worker.selectPoint(snapshot.token,0.5,0.25)
  assert.equal(calls.length,0)
  await worker.execute(preview.ticket)
  assert.equal(calls[0].kind,"click")
  assert.equal(calls[0].y,0.25)
  await assert.rejects(worker.execute(preview.ticket),/refresh/)
})
const {splitCommands,canAdvance}=require("../dist/core/routine")
test("Local routines parse Chinese, English and quoted text without running data as commands",()=>{
  assert.deepEqual(splitCommands("先点击目的地，然后输入京都，再点击搜索"),["点击目的地","输入京都","点击搜索"])
  assert.deepEqual(splitCommands("请帮我在目的地输入京都，再点击搜索"),["点击 目的地","输入 京都","点击搜索"])
  assert.deepEqual(splitCommands("Fill Destination with Kyoto, then click Search"),["Click Destination","Type Kyoto","click Search"])
  assert.deepEqual(splitCommands("Click Note → Type “Buy milk, then click Save”"),["Click Note","Type “Buy milk, then click Save”"])
  assert.equal(localIntent("Type “Buy milk, then click Save”",[],"en").text,"Buy milk, then click Save")
  assert.deepEqual(splitCommands("往上滚动三次"),Array(3).fill("往上滚动"))
  assert.throws(()=>splitCommands("向下滚动八次，然后点击保存"),/tooMany/)
  assert.throws(()=>splitCommands("Type hello\nworld"),/badText/)
  assert.equal(localIntent("点击 个人中心按钮",labels,"zh").label,2)
  assert.equal(localIntent("Click Issues",[{...labels[0],text:"◎ Issues"},{...labels[1],text:"All issues"}],"en").label,1)
})
test("Subsequent clicks require a full, low-impact label match",()=>{
  const click={kind:"click",label:1}
  const fields=[{...labels[0],text:"Search"}]
  assert.equal(canAdvance(click,"Click Search",fields,"type"),true)
  assert.equal(canAdvance(click,"Click #1",fields,"type"),false)
  assert.equal(canAdvance(click,"Click Sea",fields,"type"),false)
  for(const text of ["Delete","Order","Sign in","Send","发送","购买","删除记录","确认付款","Search and submit"]) {
    assert.equal(canAdvance(click,"click "+text,[{...fields[0],text}],"type"),false)
  }
  assert.equal(canAdvance({kind:"type",text:"Ferry"},"",[],"click"),true)
  assert.equal(canAdvance({kind:"type",text:"Ferry"},"",[],"scroll"),false)
  assert.equal(canAdvance({kind:"type",text:"验证码 123"},"",[],"click"),false)
})
test("A command preempts a pending live refresh and cannot lose its reviewed frame",async()=>{
  let release
  let times=0
  const session=new Session({
    capture:async()=>++times===1?frame:new Promise(resolve=>{release=resolve}),
    act:async()=>{}
  },()=>2000)
  await session.capture("1:1")
  const update=session.observe(frame.token)
  const plan=await session.plan({...query,sharing:"local"},"en",click)
  release({...frame,token:"next"})
  await assert.rejects(update,{name:"AbortError"})
  assert.deepEqual(session.marker(plan.ticket),{x:plan.x,y:plan.y})
  assert.throws(()=>session.marker("wrong"),/refresh/)
  await assert.rejects(session.observe(frame.token),/refresh/)
  await session.execute(plan.ticket)
  assert.throws(()=>session.current(frame.token),/refresh/)
})
test("Resume shares only action kinds and explicitly reviewed preferences",async()=>{
  const {worker}=session()
  await worker.capture("1:1")
  await worker.plan({...query,instruction:"Continue",completed:["click","type"],preferences:"Keep it brief"},"en",async prompt=>{
    const body=JSON.parse(prompt.user)
    assert.deepEqual(body.completed,["click","type"])
    assert.equal(body.preferences,"Keep it brief")
    return '{"kind":"answer","message":"done"}'
  })
  await assert.rejects(worker.plan({...query,completed:["private text"]},"en",click),/badText/)
  await assert.rejects(worker.plan({...query,preferences:"bad\ninput"},"en",click),/badText/)
})
test("Combine visible controls with OCR without conflating separate buttons",()=>{
  const {mergeLabels}=require("../dist/core/intent")
  const search={text:"Search",x:.1,y:.4,w:.12,h:.06,role:"button"}
  const other={...search,x:.7}
  const words=[
    {...search,text:"◎ Search",x:.11,y:.41,w:.08,h:.03,role:undefined},
    {...other,text:"Search",x:.71,w:.08,h:.03,role:undefined},
    {text:"Guide",x:.1,y:.02,w:.2,h:.05}
  ]
  const result=mergeLabels(words,[search,search,other,{...search,y:1.5},{...other,role:"secret"}])
  assert.deepEqual(result.map(i=>[i.id,i.text]),[[1,"Guide"],[2,"Search"],[3,"Search"]])
  assert.equal(result[1].role,"button")
  assert.equal(localIntent("Click Search",result,"en").kind,"answer")
  assert.equal(localIntent("Click #3",result,"en").label,3)
  assert.deepEqual(mergeLabels(words,null),cleanLabels(words))
})
test("A spoken field description prefers an input and keeps ambiguous choices local",()=>{
  const controls=[
    {...labels[0],text:"Search",role:"button"},
    {...labels[1],text:"Search field",role:"input"},
    {...labels[2],text:"Destination",role:"input"}
  ]
  for (const command of ["Click the search box.","Click on the search bar","点一下搜索框","查找搜索栏"]) {
    assert.equal(localIntent(command,controls,"en").label,2)
  }
  assert.equal(localIntent("Click Search",controls,"en").label,1)
  assert.equal(localIntent("Click the Destination field",controls,"en").label,3)
  const choice=localIntent("点击输入框",controls,"zh")
  assert.equal(choice.kind,"answer")
  assert.deepEqual(choice.options,{kind:"click",labels:[2,3]})
  assert.equal(localIntent("Find Text field",controls,"en").options.kind,"point")
  assert.equal(parseIntent(JSON.stringify(choice),controls,"text").options,undefined)
})

test("Live viewing is bound to the selected window, yields to review and cannot replay a ticket",async()=>{
  const {worker,calls}=session()
  assert.throws(()=>worker.startWatch("missing"),/refresh/)
  await worker.capture(frame.target.id)
  assert.throws(()=>worker.startWatch("not the selected view"),/refresh/)
  const preview=worker.startWatch(frame.token)
  assert.equal(preview.id,frame.target.id)
  assert.equal(preview.signal.aborted,false)
  const still=await worker.observe(frame.token)
  assert.equal(preview.signal.aborted,true)
  const plan=await worker.plan({...query,token:still.token,sharing:"local"},"en",click)
  assert.throws(()=>worker.startWatch(still.token),/refresh/)
  assert.equal(calls.length,0)
  await worker.execute(plan.ticket)
  assert.throws(()=>worker.startWatch(still.token),/refresh/)
  assert.equal(calls.length,1)
})

test("Cancelling, changing windows and replacing a viewer each stop the last feed",async()=>{
  const {worker}=session()
  await worker.capture(frame.target.id)
  const first=worker.startWatch(frame.token)
  const second=worker.startWatch(frame.token)
  assert.equal(first.signal.aborted,true)
  assert.equal(second.signal.aborted,false)
  await worker.capture(frame.target.id)
  assert.equal(second.signal.aborted,true)
  const last=worker.startWatch(frame.token)
  worker.cancel(true)
  assert.equal(last.signal.aborted,true)
  assert.throws(()=>worker.startWatch(frame.token),/refresh/)
})

test("Search box prefers an in-page field over browser navigation in either language",()=>{
  const site={...labels[0],role:"input",text:"Search Wikipedia"}
  const second={...labels[2],role:"input",text:"站内搜索"}
  for (const name of ["在 Google 中搜索，或输入网址","问问 Google 或输入网址","搜索或输入网站名称","Search Google or type a URL",
                       "Address and search bar","Search or enter website name","Search with Google or enter address"]) {
    const bar={...labels[1],role:"input",text:name}
    for (const phrase of ["点击搜索框","Click the search box","Find the search field"]) {
      assert.throws(()=>localIntent(phrase,[bar],"en"),/noMatch/)
      assert.equal(localIntent(phrase,[bar,site],"en").label,site.id)
      assert.deepEqual(localIntent(phrase,[bar,site,second],"zh").options.labels,[site.id,second.id])
    }
    for (const phrase of ["点击地址栏","Click the address bar","Find URL bar"])
      assert.equal(localIntent(phrase,[site,bar],"zh").label,bar.id)
    assert.equal(localIntent("Click #2",[site,bar],"en").label,bar.id)
    assert.equal(localIntent("Click the input field",[site,bar],"en").kind,"answer")
  }
  const address={...labels[3],text:"Search by delivery address",role:"input"}
  assert.deepEqual(localIntent("点击搜索框",[site,address],"zh").options.labels,[site.id,address.id])
})
test("Vision presets use the current defaults and keep explicitly saved IDs",()=>{
  for (const [id,model] of [["deepseek","deepseek-flash"],["hunyuan","hy4"],["gemini","gemini-3.6-flash"]]) {
    const p=validate(providers.find(p=>p.id===id))
    assert.equal(p.model,model)
    if (id==="hunyuan") assert.equal(p.endpoint,"https://tokenhub.tencentmaas.com/v1")
    assert.ok(JSON.stringify(requestFor(p,"fixture",{system:"rules",user:"text",image:"aW1hZ2U="}).body).includes("aW1hZ2U="))
    assert.equal(validate({...p,model:"custom-name"}).model,"custom-name")
  }
})

test("Model choices are bounded, deduplicated and valid as deployment IDs",()=>{
  assert.deepEqual(modelNames("openai",{data:[{id:"a/b:4b"},null,{id:"a/b:4b"},{id:"a b"},{id:"<html>"},{id:"other"}]}),["a/b:4b","other"])
  assert.deepEqual(modelNames("anthropic",{data:[{id:"claude-a"}]}),["claude-a"])
  assert.deepEqual(modelNames("gemini",{models:[
    {name:"models/embed",supportedGenerationMethods:["embedContent"]},
    {name:"models/flash",supportedGenerationMethods:["generateContent"]},
    {name:"flash"}
  ]}),["flash"])
  for(const result of [null,{}, {data:[{name:"x"}]}, {data:[{id:"x".repeat(181)}]}])
    assert.throws(()=>modelNames("openai",result),/noModels/)
  assert.equal(modelNames("openai",{data:Array.from({length:2100},(_,i)=>({id:"m"+i}))}).length,2000)
})

test("Model lists use provider authentication, never send a prompt and stop on redirects or cancellation",async()=>{
  const requests=[]
  const server=http.createServer((req,res)=>{
    requests.push({headers:req.headers,path:req.url,method:req.method})
    if (req.url.startsWith("/redirect/")) {
      res.writeHead(302,{location:"/unexpected"})
      return res.end()
    }
    res.end(JSON.stringify({data:[{id:"alpha"}],models:[{name:"models/alpha"}]}))
  })
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve))
  const base="http://127.0.0.1:"+server.address().port
  const signal=new AbortController().signal
  try {
    for (const [id,header,key] of [["openai","authorization","Bearer fixture"],["claude","x-api-key","fixture"],
      ["gemini","x-goog-api-key","fixture"],["ollama","authorization",undefined]]) {
      const p=validate({id,endpoint:base+"/v1/",model:"unused"})
      assert.deepEqual(await listModels(p,key?"fixture":"",signal),["alpha"])
      const {headers,path,method}=requests.at(-1)
      assert.equal(path,"/v1/models")
      assert.equal(method,"GET")
      assert.equal(headers[header],key)
      assert.equal(headers["content-length"],undefined)
      if (id==="claude") assert.ok(headers["anthropic-version"])
    }
    const remote=validate({id:"openai",endpoint:base+"/redirect",model:"m"})
    await assert.rejects(listModels(remote,"",signal),/noKey/)
    await assert.rejects(listModels(remote,"fixture",signal),/network/)
    await assert.rejects(listModels(remote,"fixture",AbortSignal.abort()),/cancelled/)
    assert.equal(requests.length,5)
  } finally { server.close() }
})

test("Saved keys stay with the exact provider and endpoint, including previous presets",()=>{
  const fs=require("node:fs")
  const path=require("node:path")
  const tmp=fs.mkdtempSync(path.join(require("node:os").tmpdir(),"skydive-settings-"))
  const electron=require.resolve("electron")
  const original=require.cache[electron]
  const configPath=require.resolve("../dist/main/config")
  const api={
    app:{getPath:()=>tmp,getLocale:()=>"en",getVersion:()=>"test"},
    safeStorage:{isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s),decryptString:buf=>buf.toString()}
  }
  try {
    require.cache[electron]={exports:api}
    const {Config}=require(configPath)
    const old={id:"hunyuan",model:"hunyuan-turbos-latest",endpoint:"https://api.hunyuan.cloud.tencent.com/v1"}
    new Config().save(old,"fixture","en",false)
    const config=new Config()
    assert.equal(config.current.model,old.model)
    assert.equal(config.secretFor({...old,model:"other"}),"fixture")
    assert.equal(config.secretFor({...old,id:"custom"}),"")
    assert.equal(config.secretFor({...old,endpoint:old.endpoint+"/other"}),"")
    const preset=providers.find(p=>p.id===old.id)
    assert.equal(config.secretFor(preset),"")
    assert.equal(config.secret,"fixture")
    assert.ok(!JSON.stringify(config.read()).includes("fixture"))
    config.save(preset,"","en",false)
    assert.equal(config.secret,"")
    assert.deepEqual(config.read().saved,[])
  } finally {
    if (original) require.cache[electron]=original
    else delete require.cache[electron]
    delete require.cache[configPath]
    fs.rmSync(tmp,{recursive:true,force:true})
  }
})
test("Only explicit window verbs in local steps can open a target picker",()=>{
  const {splitCommands,windowCommand}=require("../dist/core/routine")
  for (const [goal,trail] of [
    ["切到行程笔记，然后点击到达地，再输入苏黎世，最后切回上一个窗口",
      ["切到行程笔记","点击到达地","输入苏黎世","切回上一个窗口"]],
    ["Switch to Route notes then click Arrival then type Zurich then switch to previous window",
      ["Switch to Route notes","click Arrival","type Zurich","switch to previous window"]]
  ]) {
    const steps=splitCommands(goal)
    assert.deepEqual(steps,trail)
    assert.ok(windowCommand(steps[0]).query)
    assert.equal(windowCommand(steps[1]),undefined)
    assert.equal(windowCommand(steps[2]),undefined)
    assert.deepEqual(windowCommand(steps[3]),{previous:true,query:""})
  }
  assert.deepEqual(windowCommand("切换窗口"),{previous:false,query:""})
  assert.deepEqual(windowCommand("switch back"),{previous:true,query:""})
  assert.equal(windowCommand("Click Switch to another window"),undefined)
  assert.deepEqual(splitCommands("Type “hello, then switch to Chrome”"),["Type “hello, then switch to Chrome”"])
  assert.throws(()=>parseIntent('{"kind":"switch","window":"Chrome"}',labels,"text"),/invalidPlan/)
})
test("Reordered labels and different explanations cannot mask a repeated model step",()=>{
  const {stepKey}=require("../dist/core/routine")
  const action=localIntent("Click Downloads",labels,"en")
  const first=stepKey(action,frame)
  const reassigned={...frame,labels:[...labels].reverse().map((b,i)=>({...b,id:i+1}))}
  assert.equal(stepKey({...action,label:4,message:"New reason"},reassigned),first)
  assert.notEqual(stepKey({...action,x:.8},frame),first)
  assert.notEqual(stepKey(action,{...frame,labels:labels.slice(1)}),first)
  assert.notEqual(stepKey({...action,kind:"point"},frame),first)
})
test("An already confirmed step is not sent back as an unfulfilled requirement",async()=>{
  const {worker}=session()
  await worker.capture("1:1")
  const result=await worker.plan({...query,completed:["click"]},"en",async prompt=>{
    assert.equal(JSON.parse(prompt.user).requiredAction,undefined)
    return '{"kind":"answer","message":"Downloads opened"}'
  })
  assert.equal(result.kind,"answer")
})
test("Single input keys are a closed set and never advance automatically",()=>{
  const {splitCommands,canAdvance}=require("../dist/core/routine")
  const {voicePermission}=require("../dist/core/speech")
  const steps=splitCommands("点击搜索框，输入科莫湖，再按回车键")
  assert.deepEqual(steps,["点击搜索框","输入科莫湖","按回车键"])
  assert.deepEqual(splitCommands("Type Milano then press Enter"),["Type Milano","press Enter"])
  for(const [input,key] of [["按回车键","Enter"],["Press return","Enter"],["hit the Tab key","Tab"],
      ["按制表键","Tab"],["按下上方向键","Up"],["按向下键","Down"],["Press ArrowLeft","Left"],["Press right arrow","Right"]]){
    const intent=localIntent(input,labels,"zh")
    assert.deepEqual(intent,{kind:"press",key,message:""})
    assert.equal(canAdvance(intent,input,labels,"type"),false)
    assert.equal(voicePermission(intent,input,labels).run,false)
    assert.equal(parseIntent(JSON.stringify(intent),labels,"text",input).key,key)
    assert.throws(()=>parseIntent(JSON.stringify(intent),labels,"text","Complete this form"),/invalidPlan/)
  }
  for (const bad of ["Press Ctrl+C","Press Alt+Tab","press Enter twice","Press F1","按删除键"]) {
    assert.throws(()=>localIntent(bad,[],"zh"),/noMatch/)
  }
  assert.throws(()=>parseIntent('{"kind":"press","key":"Tab"}',labels,"text","Press Enter"),/invalidPlan/)
  assert.equal(localIntent("Type Press Enter",labels,"en").kind,"type")
})
test("A model can acknowledge only the key explicitly requested for a reviewed action",async()=>{
  const {worker}=session()
  await worker.capture("1:1")
  const request={...query,instruction:"Press Enter"}
  const plan=await worker.plan(request,"en",async prompt=>{
    const {requiredAction}=JSON.parse(prompt.user)
    assert.deepEqual(requiredAction,{kind:"press",key:"Enter"})
    return JSON.stringify(requiredAction)
  })
  assert.equal(plan.kind,"press")
  await assert.rejects(worker.plan(request,"en",async()=>'{"kind":"press","key":"Tab"}'),/invalidPlan/)
})
test("Direct text tasks quote a newly visible line without sharing it or asserting success",()=>{
  const {visibleChange}=require("../dist/core/routine")
  const button={text:"Downloads",role:"button"}
  const change=after=>visibleChange([button],after,{kind:"click"})
  assert.equal(change([{text:"Downloads "},{text:"Download Python 3",role:"link"},{text:"Latest releases"}]),"Latest releases")
  assert.equal(change([{text:"Downloads"},{text:"search term",role:"input"}]),undefined)
  assert.equal(visibleChange([],[{text:"Result for Kyoto"}],{kind:"type",text:"Kyoto"}),undefined)
  assert.equal(change([{text:"提醒已设为 18:30"}]),"提醒已设为 18:30")
})

test("A named navigation hint uses the actual ID, ignores duplicates and never supplies an example ID",()=>{
  const {namedNavigation,systemText}=require("../dist/core/intent")
  const link={id:31,role:"link",text:"Ferry tickets"}
  const item={id:42,role:"button",text:"明天的船票"}
  const options=[link,item]
  assert.deepEqual(namedNavigation("Open Ferry tickets and tell me the fare",options),{kind:"click",label:31})
  assert.deepEqual(namedNavigation("请帮我找到明天的船票，再看一下发船时间。",options),{kind:"click",label:42})
  assert.deepEqual(namedNavigation("Where are my ferry tickets?",options),{kind:"point",label:31})
  assert.deepEqual(namedNavigation("请问明天的船票在哪里？",options),{kind:"point",label:42})
  assert.equal(namedNavigation("Open Ferry tickets",options.concat({...link,id:32})),undefined)
  assert.equal(namedNavigation("Open Ferry tickets",[{...link,role:"input"}]),undefined)
  assert.equal(namedNavigation("Open Ferry tickets",[{...link,text:"Ferry ticket"}]),undefined)
  assert.equal(namedNavigation("Open Ferry tickets without clicking",options),undefined)
  assert.equal(namedNavigation("不要打开明天的船票",options),undefined)
  assert.equal(namedNavigation("Open Delete",[{...item,text:"Delete"}]),undefined)
  assert.doesNotMatch(systemText("zh",false),/"label":\d/)
})

test("A request for a location or a no-click instruction never offers an unrelated click",async()=>{
  const {worker,calls}=session()
  await worker.capture("1:1")
  for(const instruction of ["Where is Downloads?","Downloads 在哪里","Don't click Downloads","请不要点击 Settings"])
    await assert.rejects(worker.plan({...query,instruction},"en",click),/mismatch/)
  assert.deepEqual(calls,[])
})

test("A result check cannot produce another action ticket after a single direct command",async()=>{
  const {worker}=session()
  await worker.capture("1:1")
  const plan=await worker.plan(query,"en",click)
  assert.equal(plan.last,true)
  await worker.execute(plan.ticket)
  await worker.capture("1:1")
  const report={...query,completed:["click"],report:true}
  await assert.rejects(worker.plan({...query,report:true},"en",click),/badText/)
  await assert.rejects(worker.plan(report,"en",click),/reportFailed/)
  await assert.rejects(worker.execute(plan.ticket),/refresh/)
  const result=await worker.plan(report,"en",async prompt=>{
    assert.match(prompt.system,/Report only/)
    return "The Downloads screen is visible."
  })
  assert.equal(result.kind,"answer")
  await assert.rejects(worker.execute(result.ticket),/refresh/)
})
test("Each explicit step constrains a small model separately, including the final key",async()=>{
  const {worker}=session()
  const done=[]
  for(const expected of ["click","type","press"]) {
    await worker.capture("1:1")
    const plan=await worker.plan({...query,instruction:"Click Downloads then type Milan then press Enter",completed:done},
      "en",async prompt=>{
        const requested=JSON.parse(prompt.user).requiredAction
        assert.equal(requested.kind,expected)
        return JSON.stringify(requested)
      })
    assert.equal(!!plan.last,expected==="press")
    await worker.execute(plan.ticket)
    done.push(expected)
  }
})
