export type Language = "en" | "zh"
export type Protocol = "openai" | "anthropic" | "gemini"
export type Sharing = "local" | "text" | "image"
export type Provider = {
  id: string
  name: string
  protocol: Protocol
  endpoint: string
  model: string
  vision: boolean
  local?: boolean
}
export type Profile = Pick<Provider, "id" | "model" | "endpoint">
export type Controls = {
  key:"Space"|"K"|"J"
  pace:number
  refocus:boolean
  instructions:string
  voice:"dictate"|"session"
  theme:"system"|"light"|"dark"
}
export type Settings = {
  controls: Controls
  language: Language
  profiles: Profile[]
  active: string
  saved: string[]
  providers: Provider[]
  shortcut: string
  interrupt: string
  version: string
  platform: string
}
export type Target = { id: string, name: string }
export type Box = { x: number, y: number, w: number, h: number }
export type Label = Box & { id: number, text: string, role?:string }
export type Snapshot = {
  target: Target
  image: string
  labels: Label[]
  width: number
  height: number
  time: number
  token: string
}
export type InputKey = "Enter"|"Tab"|"Up"|"Down"|"Left"|"Right"
export type Intent =
  | { kind: "answer", message: string, options?: {kind:"click"|"point",labels:number[]} }
  | { kind: "point" | "click", x: number, y: number, label?: number, message: string }
  | { kind: "press", key:InputKey, message:string }
  | { kind: "scroll", direction: "up" | "down", distance?: "small" | "page", message: string }
  | { kind: "type", text: string, message: string }
export type Plan = Intent & { ticket:string, last?:true }
export type TalkEvent =
  | {kind:"ready"}
  | {kind:"corrected"}
  | {kind:"transcript",text:string}
  | {kind:"reading",instruction:string}
  | {kind:"aim",instruction:string,plan:Plan,frame:Snapshot}
  | {kind:"done",instruction:string}
export type TalkReview = {instruction:string,plan?:Plan,frame:Snapshot,rest:string[]}
export type Query = {
  token:string, instruction:string, sharing:Sharing, omit:number[]
  completed?:Intent["kind"][], preferences?:string, follow?:Profile, report?:boolean
}
export type Reply<T> = { ok: true, value: T } | { ok: false, error: string }
export type API = {
  settings(): Promise<Reply<Settings>>
  save(profile: Profile, secret: string, language: Language, forget: boolean): Promise<Reply<Settings>>
  customize(controls:Controls):Promise<Reply<Settings>>
  listModels(id:string,endpoint:string,secret:string):Promise<Reply<string[]>>
  test(): Promise<Reply<string>>
  site(): Promise<Reply<void>>
  targets(): Promise<Reply<Target[]>>
  openPrivacy(pane:"screen"|"control"):Promise<Reply<void>>
  capture(id:string,activateName?:string): Promise<Reply<Snapshot>>
  watch(token:string):Promise<Reply<void>>
  onFrame(callback:(token:string,image:string)=>void):void
  observe(token:string):Promise<Reply<Snapshot>>
  compact(on:boolean):Promise<Reply<boolean>>
  compactSize(height:number):Promise<Reply<void>>
  windowAction(action:"minimize"|"maximize"|"close"):Promise<Reply<void>>
  nextStep(token:string,delay:number):Promise<Reply<boolean>>
  annotate(token:string,ticket?:string):Promise<Reply<void>>
  selectPoint(token:string,x:number,y:number):Promise<Reply<Plan>>
  plan(request: Query): Promise<Reply<Plan>>
  execute(ticket:string,automatic?:boolean,more?:boolean): Promise<Reply<void>>
  listen(language: Language): Promise<Reply<string>>
  talk(token:string,id:string):Promise<Reply<TalkReview|null>>
  onTalk(callback:(id:string,event:TalkEvent)=>void):void
  mute():Promise<Reply<void>>
  cancel(clear: boolean): Promise<Reply<void>>
  pin(on: boolean): Promise<Reply<void>>
  onEvent(callback: (event: string, detail?:string) => void): void
}
