const paths:Record<string,string> = {
  globe:"M22 12A10 10 0 1 1 2 12a10 10 0 1 1 20 0ZM2 12h20M12 2q-9 10 0 20 9-10 0-20",
  pin:"M9 4h6l-1 4 4 5v2H6v-2l4-5zM12 15v6",
  settings:"M10 3h4l.7 2.5L17 7l2.5-.5 2 3.5-1.8 2 1.8 2-2 3.5L17 17l-2.3 1.5L14 21h-4l-.7-2.5L7 17l-2.5.5-2-3.5 1.8-2-1.8-2 2-3.5L7 7l2.3-1.5zM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
  window:"M4 4h16q2 0 2 2v12q0 2-2 2H4q-2 0-2-2V6q0-2 2-2ZM2 9h20M6 6.5h.1M9 6.5h.1",
  chevron:"m6 9 6 6 6-6",
  refresh:"M20 11a8 8 0 1 0-2 6M20 5v6h-6",
  scan:"M8 3H5q-2 0-2 2v3m13-5h3q2 0 2 2v3M3 16v3q0 2 2 2h3m8 0h3q2 0 2-2v-3M7 12h10M7 8h10M7 16h6",
  compass:"M22 12A10 10 0 1 1 2 12a10 10 0 1 1 20 0Zm-5-5-3 7-7 3 3-7z",
  heart:"M12 20C8 17 2 13 2 8a5 5 0 0 1 10-1 5 5 0 0 1 10 1c0 5-6 9-10 12Z",
  calendar:"M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2Zm-2 5h18M8 3v4m8-4v4",
  users:"M14 20v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M12 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0Zm4-4a4 4 0 0 1 0 8m2 3q4 0 4 6",
  pencil:"M3 21l5-1 13-13-4-4L4 16zM14 6l4 4",
  cursor:"M3 3l17 7-7 3-3 7z",
  shield:"M12 2q4 3 9 3v6q0 7-9 11-9-4-9-11V5q5 0 9-3ZM8 12l3 3 5-6",
  list:"M8 6h13M8 12h13M8 18h13M3 6h.5M3 12h.5M3 18h.5",
  steps:"m3 5 2 2 3-4M12 6h9m-9 6h9m-9 6h9M3 12h3m-3 6h3",
  minimize:"M4 12h16", maximize:"M5 5h14v14H5z",
  compact:"M3 4h18v16H3zM11 12h7v5h-7z",
  expand:"M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6",
  pen:"M4 17 16 5l3 3L7 20l-4 1zM14 7l3 3M16 5l2-2a2 2 0 0 1 3 3l-2 2M11 20h9",
  wave:"M3 10v4m4-8v12m5-15v18m5-15v12m4-8v4",
  live:"M2 12h4l3-8 5 16 3-8h5",
  lock:"M6 10h12a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2ZM8 10V7a4 4 0 0 1 8 0v3m-4 4v3",
  mapPin:"M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0ZM14.5 10a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0",
  enter:"M20 5v9H4m5-5-5 5 5 5",
  play:"m7 4 12 8-12 8z",
  dot:"M6 12h.1M12 12h.1M18 12h.1",
  history:"M3 12a9 9 0 1 0 3-6l-3 4m0-6v6h6m3-3v6l4 2",
  repeat:"M3 10V8a3 3 0 0 1 3-3h14l-3-3m3 3-3 3m4 6v2a3 3 0 0 1-3 3H4l3-3m-3 3 3 3",
  clear:"M3 12a9 9 0 1 0 3-6l-3 4m0-6v6h6",
  check:"M4 12l5 5L20 6",
  sliders:"M3 7h3m4 0h11M3 17h11m4 0h3M10 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0Zm8 10a2 2 0 1 1-4 0 2 2 0 1 1 4 0Z",
  mic:"M9 5a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0zM5 11a7 7 0 0 0 14 0m-7 7v4",
  arrow:"M12 20V4m-7 7 7-7 7 7",x:"M6 6l12 12M6 18 18 6",
  warn:"M12 3 2 21h20zM12 10v4m0 3v.3",
  search:"M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5 6 6",
  scroll:"M12 3v18m-5-5 5 5 5-5M7 8l5-5 5 5",
  next:"m8 5 7 7-7 7"
}
export function icon(name:string) {
  const holder=document.createElement("i")
  const xmlns="http://www.w3.org/2000/svg"
  const svg=document.createElementNS(xmlns,"svg")
  for (const [key,value] of Object.entries({viewBox:"0 0 24 24",fill:"none",stroke:"currentColor",
    "stroke-width":"1.8","stroke-linecap":"round","stroke-linejoin":"round","aria-hidden":"true"})) svg.setAttribute(key,value)
  const path=document.createElementNS(xmlns,"path")
  path.setAttribute("d",paths[name])
  svg.append(path)
  holder.append(svg)
  return holder
}
