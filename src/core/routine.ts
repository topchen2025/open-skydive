import { Issue, validText } from "./intent"
import type { Intent, Label } from "./types"

export const maxSteps=8

const verbs=String.raw`(?:click\s|find\s|point\s|scroll\s|type\s|tap\s|点击|点按|点一下|查找|指向|找到|输入|键入|(?:向|往)?[上下](?:滚动|滚|翻|滑))`
const separator=new RegExp(
  String.raw`\s*(?:[;；→\n]|->|[,，]?\s*(?:and then|then|and)\s+|[，,、]?\s*(?:然后|接着|再|最后)|[，,、])\s*(?=`+verbs+")","giu")

// The parser is only for the user's own local command. Screen text and model
// responses never reach it. Separators inside a quoted value are literal.
export function splitCommands(input:string):string[] {
  const text=input.trim().replace(/^(?:please\s+|请(?:帮我)?|帮我|麻烦(?:你)?)(?=.+)/i,"").trim()
    .replace(/^(?:first\s+|先)/i,"")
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
    const repeat=value.match(/^(scroll\s+(?:up|down)|(?:向|往)?[上下]滚动)\s*([2-8二两三四五六七八])\s*(?:次|times)$/iu)
    if (repeat) return Array(Number(repeat[2].replace("两","2")) || "零一二三四五六七八".indexOf(repeat[2])).fill(repeat[1])
    return [value]
  })
  if (steps.length>maxSteps) throw new Issue("tooMany")
  if (!steps.every(validText)) throw new Issue("badText")
  return steps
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
