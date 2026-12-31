import { Issue, validText } from "./intent"
import { maxSteps, searchSteps, splitCommands } from "./routine"
import type { Intent, Label } from "./types"

const stopWords=/(?:^|[\s,.;!?，、。；！？])(?:please\s+)?(?:stop|cancel|pause|hold on|wait|never mind|no wait|don['’]?t|do not)\b|停(?:止|下|一下|一停|住|吧)|(?:^|请|先|[\s，,。])停(?=$|[\s，,。！？])|等一下|等一等|先别|别点|别输|不要点|打住|暂停|取消|算了|别动|住手/iu
const clean=(text:string)=>text.trim().replace(/[，,。.！!？?；;]+$/u,"").trim()
const key=(text:string)=>clean(text).normalize("NFKC").toLowerCase().replace(/\s+/g,"")

// Some on-device recognizers return no punctuation. Only infer a break
// after an explicit search field, or before a final, manually reviewed key.
// Keep quoted text literal, including words that sound like commands.
function spokenSteps(text:string) {
  const normalized=text
    .replace(/^(点)(?=搜索框|搜索栏)/u,"点一下")
    .replace(/^((?:请(?:帮我)?|帮我)?(?:点一下|点击|点按)\s*(?:搜索框|搜索栏|检索框|查询框))\s*(?=输入|键入)/u,"$1，")
    .replace(/^((?:please\s+)?(?:click|tap)\s+(?:on\s+)?(?:the\s+)?search\s+(?:box|field|bar))\s+(?=type\s)/iu,"$1 then ")
  const steps=splitCommands(normalized).flatMap(part=>{
    if (/["“”「」『』]/u.test(part)) return [part]
    const enter=part.match(/^((?:输入|键入).+?)[，,、]\s*回车(?:键)?$/u)
    if (enter) return [enter[1].trim(),"按回车"]
    const key=part.match(/^((?:输入|键入).+?)(按(?:一下|下)?\s*回车(?:键)?)$/u) ??
      part.match(/^(type\s+.+?)\s+(press\s+enter)$/iu)
    return key ? [key[1].trim(),key[2]]:[part]
  })
  if (steps.length>maxSteps) throw new Issue("tooMany")
  return steps
}

// Recognition results are cumulative hypotheses for one utterance. A following
// verb closes the preceding clause. The last clause waits for the final result.
// If recognition revises an already dispatched clause, abandon the rest.
export class SpokenTurns {
  private committed:string[]=[]
  private corrections=0

  push(raw:string, final:boolean,onCorrection:()=>void=()=>{}) {
    if (!validText(raw)) throw new Issue("badText")
    if (stopWords.test(raw)) throw new Issue("stopNow")
    // Recognizers often append a correction to an earlier hypothesis. Drop
    // the superseded work once, without interpreting the old prefix again.
    const chunks=raw.split(/(?:不对|改成|改为|说错了|\b(?:actually|correction|i meant|scratch that)\b)[\s,，、:：.!。！]*/iu)
    const corrections=chunks.length-1
    if (corrections<this.corrections) throw new Issue("changedSpeech")
    if (corrections>this.corrections) {
      onCorrection()
      this.committed=[]
    }
    this.corrections=final?0:corrections
    const text=clean(chunks.at(-1)!)
    if (!text) {
      if (this.committed.length) throw new Issue("changedSpeech")
      return []
    }
    const parts=spokenSteps(text)
    const count=final?parts.length:Math.max(0,parts.length-1)
    if (this.committed.some((phrase,i)=>!parts[i] || key(parts[i])!==key(phrase)))
      throw new Issue("changedSpeech")
    const added=parts.slice(this.committed.length,count)
    if (final) this.committed=[]
    else if (count>this.committed.length) this.committed=parts.slice(0,count)
    if (added.length>maxSteps) throw new Issue("tooMany")
    return final && parts.length===1?searchSteps(added):added
  }
}

export function searchField(label:Label) {
  const name=key(label.text)
  return label.role==="input" && /search|搜索|查找|检索|查询|搜一搜/u.test(name) &&
    !/address|url|website|网址|地址|网站|密码|验证|pass(word|code)|secret|token|code|付款|银行卡|支付|交易|转账|命令|command|terminal|console/u.test(name)
}

// Only a named, unique search input can grant a single subsequent insertion.
// A label from the next frame must still describe the very same visible box.
export function sameField(a:Label,b:Label) {
  return a.role==="input" && b.role==="input" && key(a.text)===key(b.text) &&
    Math.abs(a.x-b.x)<.005 && Math.abs(a.y-b.y)<.005 && Math.abs(a.w-b.w)<.005 && Math.abs(a.h-b.h)<.005
}

export function voicePermission(action:Intent,command:string,labels:Label[],previous?:Label) {
  if (action.kind==="scroll") return {run:true}
  if (action.kind==="point")
    return {run:/^(?:find\s|point\s|show\s|查找|找到|找一下|指向|定位)/iu.test(command)}
  if (action.kind==="click") {
    const field=labels.find(b=>b.id===action.label)
    const spoken=key(command).replace(/^(?:click|tap|点击|点按|点一下)(?:on)?(?:the)?/u,"")
    const named=/^(?:search(?:bar|field|box)|搜索(?:框|栏|输入框)|检索框|查询框)$/u.test(spoken)
    if (field && named && searchField(field) && labels.filter(searchField).length===1)
      return {run:true,selected:field}
  }
  if (action.kind==="type" && previous && searchField(previous) &&
      labels.filter(b=>sameField(b,previous)).length===1 &&
      /^[\p{L}\p{M}\p{N}][\p{L}\p{M}\p{N} '\-]{0,59}$/u.test(action.text) &&
      !/password|secret|passcode|code|token|密码|验证码|口令|密钥|令牌|身份证|银行卡|[0-9]{5}/iu.test(action.text))
    return {run:true,field:previous}
  return {run:false}
}
