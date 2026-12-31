const el=id=>document.getElementById(id)
for(const id of ["back","forward","refresh","share","existing"])
  el(id).onclick=()=>window.browserBar.navigate(id)
document.querySelector("form").onsubmit=e=>{
  e.preventDefault()
  const value=el("address").value.trim()
  window.browserBar.navigate("go",value && !value.includes(":")?"https://"+value:value)
}
document.addEventListener("keydown",e=>{
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase()==="l") {
    e.preventDefault()
    el("address").select()
  }
})
window.browserBar.onState((url,ready,lang,error,back,forward)=>{
  const zh=lang==="zh"
  document.documentElement.lang=zh?"zh-CN":"en"
  document.body.classList.toggle("start",!url)
  if (!error) el("address").value=url
  el("address").placeholder=zh?"输入网址，例如 wikipedia.org":"Enter a website, e.g. wikipedia.org"
  el("address").setAttribute("aria-label",zh?"网址":"Website address")
  el("share").disabled=!ready
  el("share").textContent=zh?"使用此页面":"Use this page"
  el("back").disabled=!back
  el("forward").disabled=!forward
  el("heading").textContent=zh?"打开新网页":"Open a website"
  el("explain").textContent=zh?
    "打开网页后，点右上角「使用此页面」。这里使用独立的登录状态，关闭窗口时会清除。":
    "Choose “Use this page” once the site opens. This window has a separate session that clears when you close it."
  el("signedIn").textContent=zh?"已在常用浏览器登录？":"Already signed in elsewhere?"
  el("existing").firstChild.textContent=zh?"选择已有窗口":"Use an open window"
  const message=error?(zh?"请检查网络或 HTTPS 地址。":"Check your connection and HTTPS address."):""
  el("error").textContent=message
  el("address").setAttribute("aria-invalid",String(error))
  el("address").title=message
  const titles=zh?["后退","前进","刷新","打开"]:["Back","Forward","Refresh","Go"]
  ;["back","forward","refresh","go"].forEach((id,i)=>{el(id).title=titles[i];el(id).setAttribute("aria-label",titles[i])})
})
