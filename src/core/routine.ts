import { Issue, validText } from "./intent"
import type { Intent, Label, Snapshot } from "./types"

export const maxSteps=8

const verbs=String.raw`(?:switch\s+(?:(?:back\s+)?to\s|windows?|back\b)|切换到|切到|切回|切换窗口|press\s|hit\s|按(?:一下|下)?\s*(?:回车|回車|Enter|Tab|制表|向?[上下左右])|click\s|find\s|point\s|scroll\s|type\s|tap\s|fill\s|点击|点按|点一下|查找|指向|找到|输入|键入|(?:向|往)?[上下](?:滚动|滚|翻|滑))`
const continuation=new RegExp(
  String.raw`^(?:(?:and then|then|and)[,\s]+|(?:然后|接着|最后|再)[，,\s]*)(?=`+verbs+")","iu")
const separator=new RegExp(
  String.raw`\s*(?:[;；→\n]|->|(?:[,，]\s*)?\b(?:and then|then|and)\s+|[，,、]?\s*(?:然后|接着|再|最后)|[，,、])\s*(?=`+verbs+")","giu")

// The parser is only for the user's own local command. Screen text and model
// responses never reach it. Separators inside a quoted value are literal.
export function splitCommands(input:string):string[] {
  const text=input.trim().replace(/^(?:please\s+|请(?:帮我)?|帮我|麻烦(?:你)?)(?=.+)/i,"").trim()
    .replace(/^(?:first\s+|先)/i,"").replace(continuation,"")
  if (!text || text.length>500) throw new Issue("badText")
  const parts:string[]=[]
  let start=0, quote="",cursor=0
  const pairs:Record<string,string>={'"':'"',"“":"”","「":"」","『":"』"}
  for (const match of text.matchAll(separator)) {
    const at=match.index!
    for(;cursor<at;cursor++) {
      if (quote===text[cursor]) quote=""
      else if (!quote) quote=pairs[text[cursor]]??""
    }
    if (quote) continue
    parts.push(text.slice(start,at).trim())
    start=at+match[0].length
    cursor=start
  }
  parts.push(text.slice(start).trim())
  const steps=parts.flatMap(value=>{
    const entry=value.match(/^在(.{1,70}?)(?:输入框(?:中|里)?|栏(?:中|里)?|中|里)?(?:输入|填写)[：:\s]*(.+)$/u)
    if (entry) return ["点击 "+entry[1],"输入 "+entry[2]]
    const fill=value.match(/^fill\s+(.{1,70}?)\s+with\s+(.+)$/iu)
    if (fill) return ["Click "+fill[1],"Type "+fill[2]]
    const repeat=value.match(/^(scroll\s+(?:up|down)|(?:向|往)?[上下](?:滚动?|滑动?|翻))\s*([2-8二两三四五六七八])\s*(?:次|times)$/iu)
    if (repeat) return Array(Number(repeat[2].replace("两","2")) || "零一二三四五六七八".indexOf(repeat[2])).fill(repeat[1])
    return [value]
  })
  if (steps.length>maxSteps) throw new Issue("tooMany")
  if (!steps.every(validText)) throw new Issue("badText")
  return steps
}

// This shorthand is only for a complete local instruction. Never expand
// a partial query, text copied from a page or a model's reply. Confirming
// Enter remains a separate step even in continuous or voice mode.
export function searchSteps(parts:string[]):string[] {
  if (parts.length!==1) return parts
  const query=parts[0].match(/^(?:搜(?:索)?一下|搜一搜|search for\s+)\s*([\p{L}\p{N}][\p{L}\p{M}\p{N} '\-]{0,59})[。.!！]?$/iu)
  if (!query) return parts
  const term=query[1].trim()
  return parts[0].startsWith("搜")?["点击搜索框","输入 "+term,"按回车"]:
    ["Click the search box","Type "+term,"Press Enter"]
}

// A window change is a user choice in the picker. No model response or
// text from another window can authorize a change of target.
export function windowCommand(command:string) {
  const text=command.trim()
  if (/^(?:switch windows?|切换窗口)$/iu.test(text)) return {query:"",previous:false}
  if (/^(?:switch back|切回)$/iu.test(text)) return {query:"",previous:true}
  const match=text.match(/^(?:switch (?:back )?to\s+|切换到|切到|切回)\s*(.{1,140})$/iu)
  if (!match) return
  let query=match[1].replace(/^(?:the\s+)?(?:window\s+)?["“「]?/iu,"").replace(/["”」]$/u,"").trim()
  const previous=/^(?:(?:previous|last) window|上一?个窗口|上一窗口)$/iu.test(query)
  if (previous) query=""
  else query=query.replace(/\s*窗口$/u,"").replace(/\s+window$/iu,"")
  return {query,previous}
}

// A model can change its explanation or rearrange label IDs without making
// progress. Compare the target and the visible screen, ignoring that noise.
export function stepKey(step:Intent,view:Snapshot) {
  const grid=(n:number)=>Math.round(n*100)
  const screen=view.labels.map(b=>[b.text,grid(b.x),grid(b.y)]).sort()
  const action="x" in step ? [grid(step.x),grid(step.y)] :
    step.kind==="type"?step.text:step.kind==="scroll"?[step.direction,step.distance]:step.kind==="press"?step.key:null
  return JSON.stringify([view.target.id,view.target.name,screen,step.kind,action])
}

// A small text model cannot see whether a click succeeded. Quote a fresh
// label from the actual view instead of asking it to guess. Do not quote
// fields or a value the user just entered. Prefer headings over navigation.
export function visibleChange(before:Label[],after:Label[],action:Intent) {
  const normal=(text:string)=>text.normalize("NFKC").toLowerCase().replace(/\s+/gu," ").trim()
  const seen=new Set(before.map(label=>normal(label.text)))
  const inserted=action.kind==="type"?normal(action.text):""
  const fresh=after.filter(label=>{
    const text=normal(label.text)
    return label.role!=="input" && text.length>1 && /[\p{L}]/u.test(text) &&
      !seen.has(text) && !(inserted && text.includes(inserted))
  })
  const result=fresh.find(label=>!label.role)??fresh[0]
  if (!result) return
  return result.text.length<=74?result.text:result.text.slice(0,71)+"…"
}

// The first step always needs a click on Confirm. Subsequent steps can
// advance only for a limited set of explicit, low-impact local commands.
export function canAdvance(action:Intent, instruction:string, labels:Label[], previous:Intent["kind"]):boolean {
  if (action.kind==="point" || action.kind==="scroll") return true
  if (action.kind==="type") return previous==="click" && action.text.length<=120 &&
    !/password|secret|passcode|密码|验证码|口令|密钥|令牌|[\r\n]/i.test(action.text)
  if (action.kind!=="click" || !action.label || /#\d+/.test(instruction)) return false
  const label=labels.find(b=>b.id===action.label)?.text.trim()
  if (!label || !/^(?:search|find|filter|next(?: page)?|previous(?: page)?|show more|load more|搜索|查询|查找|下一页|上一页|筛选|展开|加载更多)$/iu.test(label)) return false
  const term=instruction.replace(/^(?:click\s+|tap\s+|点击|点按|点一下)\s*/iu,"").trim()
  return term.toLowerCase()===label.toLowerCase()
}
