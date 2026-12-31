import AppKit
import WebKit
// Disposable AppKit form with a local, network-free WebKit view.
let app = NSApplication.shared
let window=NSWindow(contentRect:NSRect(x:80,y:80,width:840,height:640),styleMask:[.titled,.closable,.resizable],backing:.buffered,defer:false)
window.title="Journey "+CommandLine.arguments[1]
window.center()
let name=NSTextField(frame:NSRect(x:75,y:495,width:610,height:43))
name.font = NSFont.systemFont(ofSize:26)
name.placeholderString="Destination"
name.setAccessibilityLabel("Destination")
let button=NSButton(frame:NSRect(x:75,y:404,width:245,height:54))
button.title = "Review"
button.bezelStyle = .regularSquare
button.font = NSFont.systemFont(ofSize:22)
let web = WKWebView(frame:NSRect(x:0,y:0,width:840,height:360))
web.loadHTMLString("""
<html><style>body{padding:50px 64px;color:#111;background:#fff}
input,button{display:block;font:25px Arial;padding:10px;width:470px;margin:18px 0;}
input::placeholder{color:#222}button{width:200px}</style>
<input aria-label="Hotel" placeholder="Hotel">
<button onclick="document.body.dataset.record=document.querySelector('input').value">Schedule</button>
</html>
""",baseURL:nil)
final class Receiver:NSObject {
    @MainActor @objc func report(_ sender: Any) {
        let value=name.stringValue
        web.evaluateJavaScript("document.body.dataset.record || ''") { answer, error in
            let text=answer as? String ?? ""
            if let output=try? JSONSerialization.data(withJSONObject:["appkit":value,"webkit":text]){
                FileHandle.standardOutput.write(output)
                FileHandle.standardOutput.write(Data([10]))
            }
        }
    }
}
let receiver=Receiver()
button.target=receiver
button.action = #selector(Receiver.report(_:))
window.contentView?.addSubview(name)
window.contentView?.addSubview(button)
window.contentView?.addSubview(web)
app.setActivationPolicy(.regular)
window.makeKeyAndOrderFront(nil)
window.makeFirstResponder(nil)
app.activate(ignoringOtherApps:true)
// Keep window identity unchanged while visibly replacing the reviewed UI.
FileHandle.standardInput.readabilityHandler = { stream in
    guard !stream.availableData.isEmpty else { return }
    DispatchQueue.main.async {
        let cover = NSView(frame:NSRect(x:0,y:365,width:840,height:240))
        cover.wantsLayer=true
        cover.layer?.backgroundColor=NSColor.systemOrange.cgColor
        window.contentView?.addSubview(cover)
        FileHandle.standardOutput.write(Data("changed\n".utf8))
    }
}
app.run()
