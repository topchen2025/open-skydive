import type { Profile, Provider, Protocol } from "./types"
import { Issue } from "./intent"

function preset(id:string, name:string, endpoint:string, model:string, vision = true,
                protocol:Protocol = "openai", local = false): Provider {
  return {id,name,endpoint,model,vision,protocol,local}
}

export const providers = [
  preset("deepseek","DeepSeek","https://api.deepseek.com/v1","deepseek-flash"),
  preset("qwen","Qwen · 通义千问","https://dashscope.aliyuncs.com/compatible-mode/v1","qwen3-vl-plus"),
  preset("doubao","Doubao · 豆包","https://ark.cn-beijing.volces.com/api/v3","doubao-seed-2-0-lite-260215"),
  preset("glm","GLM · 智谱","https://open.bigmodel.cn/api/paas/v4","glm-4.6v"),
  preset("kimi","Kimi · 月之暗面","https://api.moonshot.cn/v1","kimi-k2.5"),
  preset("minimax","MiniMax","https://api.minimax.io/v1","MiniMax-M4"),
  preset("hunyuan","Tencent TokenHub · 腾讯混元","https://tokenhub.tencentmaas.com/v1","hy4"),
  preset("ernie","ERNIE · 百度千帆","https://qianfan.baidubce.com/v2","ernie-4.5-turbo-128k",false),
  preset("silicon","SiliconFlow · 硅基流动","https://api.siliconflow.cn/v1","Qwen/Qwen3-VL-32B-Instruct"),
  preset("openai","OpenAI","https://api.openai.com/v1","gpt-5.4-mini"),
  preset("claude","Anthropic · Claude","https://api.anthropic.com/v1","claude-sonnet-5-6",true,"anthropic"),
  preset("gemini","Google · Gemini","https://generativelanguage.googleapis.com/v1beta","gemini-3.6-flash",true,"gemini"),
  preset("mistral","Mistral","https://api.mistral.ai/v1","mistral-small-latest"),
  preset("openrouter","OpenRouter","https://openrouter.ai/api/v1","openai/gpt-5.4-mini"),
  preset("ollama","Ollama","http://127.0.0.1:11434/v1","qwen3-vl:8b",true,"openai",true),
  preset("lmstudio","LM Studio","http://127.0.0.1:1234/v1","local-model",true,"openai",true),
  preset("custom","OpenAI-compatible","https://example.com/v1","",true)
]

const modelId=/^[\w.:/@+-]{1,180}$/

export function validate(profile: Profile): Provider {
  const base = providers.find(p => p.id === profile?.id)
  if (!base || typeof profile.model !== "string" || !modelId.test(profile.model) ||
      typeof profile.endpoint !== "string" || profile.endpoint.length > 512) throw new Issue("badProfile")
  let url: URL
  try { url = new URL(profile.endpoint) } catch { throw new Issue("badProfile") }
  const loopback = ["127.0.0.1","localhost","[::1]"].includes(url.hostname)
  if (url.username || url.password || url.search || url.hash || url.hostname === "example.com" ||
      (url.protocol !== "https:" && !(loopback && url.protocol === "http:")) ||
      (base.local && !loopback)) throw new Issue("badProfile")
  return {...base, model:profile.model, endpoint:url.href.replace(/\/+$/,"")}
}

export type Prompt = { system:string, user:string, image?:string }

function authHeaders(provider:Provider, secret:string):Record<string,string> {
  if (!secret && !provider.local && provider.id!=="custom") throw new Issue("noKey")
  if (provider.protocol==="anthropic") return {"x-api-key":secret,"anthropic-version":"2023-06-01"}
  if (provider.protocol==="gemini") return {"x-goog-api-key":secret}
  return secret?{Authorization:"Bearer "+secret}:{}
}

export function requestFor(provider: Provider, secret:string, prompt:Prompt) {
  const {protocol,model,endpoint} = provider
  const {system,user,image} = prompt
  if (image && !provider.vision) throw new Issue("noVision")
  const headers={"Content-Type":"application/json",...authHeaders(provider,secret)}
  // Present the approved image first so the model sees the scene before
  // the question and the list of target IDs. Text-only requests stay unchanged.
  if (protocol === "anthropic") {
    const content: unknown[] = [{type:"text",text:user}]
    if (image) content.unshift({type:"image",source:{type:"base64",media_type:"image/jpeg",data:image}})
    return {url:endpoint+"/messages",headers,body:{model,system,max_tokens:2048,messages:[{role:"user",content}]}}
  }
  if (protocol === "gemini") {
    const parts: unknown[] = [{text:user}]
    if (image) parts.unshift({inlineData:{mimeType:"image/jpeg",data:image}})
    return {url:endpoint+"/models/"+encodeURIComponent(model)+":generateContent",headers,
      body:{systemInstruction:{parts:[{text:system}]},contents:[{role:"user",parts}]}}
  }
  const content = image ? [{type:"image_url",image_url:{url:"data:image/jpeg;base64,"+image}},{type:"text",text:user}] : user
  return {url:endpoint+"/chat/completions",headers,body:{model,messages:[{role:"system",content:system},{role:"user",content}]}}
}

export function responseText(protocol:Protocol, json:any):string {
  const text = protocol === "anthropic" ? json?.content?.find?.((b:any) => b.type === "text")?.text
    : protocol === "gemini" ? json?.candidates?.[0]?.content?.parts?.find?.((p:any) => p.text && !p.thought)?.text
    : json?.choices?.[0]?.message?.content
  if (typeof text !== "string" || !text.trim()) throw new Issue("badResponse")
  return text.trim()
}

// The list is optional and never changes the active model. Some providers
// return non-chat models too. The user can still enter a deployment ID.
export function modelNames(protocol:Protocol,result:any):string[] {
  const items=protocol==="gemini"?result?.models:result?.data
  if (!Array.isArray(items)) throw new Issue("noModels")
  const choices=new Set<string>()
  for (const item of items) {
    let model=protocol==="gemini"?item?.name:item?.id
    if (typeof model!=="string") continue
    if (protocol==="gemini") {
      const methods=item.supportedGenerationMethods
      if (Array.isArray(methods) && !methods.includes("generateContent")) continue
      model=model.replace(/^models\//,"")
    }
    if (modelId.test(model)) choices.add(model)
    if (choices.size>=2000) break
  }
  if (!choices.size) throw new Issue("noModels")
  return Array.from(choices)
}

export async function listModels(provider:Provider,secret:string,signal:AbortSignal) {
  const headers=authHeaders(provider,secret)
  const response=await requestJSON(provider.endpoint+"/models",{method:"GET",headers},signal,12000)
  return modelNames(provider.protocol,response)
}

export async function complete(provider:Provider, secret:string, prompt:Prompt, signal: AbortSignal):Promise<string> {
  const {url,headers,body}=requestFor(provider,secret,prompt)
  const response=await requestJSON(url,{method:"POST",headers,body:JSON.stringify(body)},signal,60000)
  return responseText(provider.protocol,response)
}

async function requestJSON(url:string,options:RequestInit,signal:AbortSignal,ms:number):Promise<unknown> {
  const timeout=AbortSignal.timeout(ms)
  try {
    const res = await fetch(url,{...options,redirect:"error",
      signal:AbortSignal.any([signal,timeout])})
    if (!res.ok) {
      await res.body?.cancel()
      if (res.status===401 || res.status===403) throw new Issue("unauthorized")
      if (res.status===429) throw new Issue("busy")
      if (res.status===400 || res.status===404 || res.status===422) throw new Issue("modelError")
      throw new Issue("service")
    }
    if (!res.body) throw new Issue("badResponse")
    const reader = res.body.getReader()
    const parts = []
    let size = 0
    while (true) {
      const {value,done} = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > 2_000_000) { await reader.cancel(); throw new Issue("badResponse") }
      parts.push(value)
    }
    return JSON.parse(Buffer.concat(parts).toString())
  } catch (e) {
    if (e instanceof Issue) throw e
    if (e instanceof SyntaxError) throw new Issue("badResponse")
    throw new Issue(signal.aborted ? "cancelled" : timeout.aborted ? "timeout" : "network")
  }
}
