const el=id=>document.getElementById(id)
for(const id of ["back","forward","refresh","share"])
  el(id).onclick=()=>window.browserBar.navigate(id)
document.querySelector("form").onsubmit=e=>{
  e.preventDefault()
  const value=el("address").value.trim()
  window.browserBar.navigate("go",value && !value.includes(":")?"https://"+value:value)
}
window.browserBar.onState((url,ready,lang,error)=>{
  const zh=lang==="zh"
  document.documentElement.lang=zh?"zh-CN":"en"
  el("address").value=url
  el("address").placeholder=zh?"输入网站地址，例如 github.com":"Enter a website, e.g. github.com"
  el("share").disabled=!ready
  el("share").textContent=zh?"使用此页面":"Use this page"
  el("explain").textContent=zh?
    "输入 HTTPS 地址，打开网站后点击「使用此页面」。此窗口的登录状态独立，关闭后清除。":
    "Open an HTTPS site, then choose “Use this page”. This window has a separate session that is cleared when you close it."
  el("error").textContent=error?(zh?"请检查网络或 HTTPS 地址。":"Check your connection and HTTPS address."):""
  const titles=zh?["后退","前进","刷新","打开"]:["Back","Forward","Refresh","Go"]
  ;["back","forward","refresh","go"].forEach((id,i)=>el(id).title=titles[i])
})
