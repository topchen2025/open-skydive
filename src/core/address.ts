export function webAddress(value:unknown):string|undefined {
  if (typeof value!=="string" || value.length>8192 || !value.trim() || /[\u0000-\u001f]/.test(value)) return
  try {
    const url=new URL(value)
    if (url.username || url.password) return
    if (url.protocol==="https:" || (url.protocol==="http:" &&
        ["localhost","127.0.0.1","[::1]"].includes(url.hostname))) return url.href
  } catch { return }
}
