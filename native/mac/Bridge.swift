import AppKit
import AVFoundation
import CoreImage
import Carbon.HIToolbox
import ScreenCaptureKit
import Speech
import Vision

typealias Object = [String: Any]
enum Failure: Error { case reason(String) }
func fail(_ code: String) -> Failure { .reason(code) }

func reply(_ result: Object) -> Never {
    if let data = try? JSONSerialization.data(withJSONObject: result) {
        FileHandle.standardOutput.write(data)
    }
    exit(0)
}

func emit(_ event:Object) {
    guard var data=try? JSONSerialization.data(withJSONObject:event) else { return }
    data.append(10)
    FileHandle.standardOutput.write(data)
}

struct FieldBox:Decodable {
    let x,y,w,h:Double
    func matches(_ bounds:CGRect,in win:Window) -> Bool {
        let rect=win.bounds
        return abs((bounds.minX-rect.minX)/rect.width-x)<0.005 &&
            abs((bounds.minY-rect.minY)/rect.height-y)<0.005 &&
            abs(bounds.width/rect.width-w)<0.005 && abs(bounds.height/rect.height-h)<0.005
    }
}

struct Request: Decodable {
    let op: String
    let id: String?
    let host: Int32?
    let stamp: String?
    let foreground: Bool?
    let language: String?
    let x: Double?
    let y: Double?
    let direction: String?
    let distance: String?
    let key: String?
    let text: String?
    let field: FieldBox?
    let expected: FieldBox?
    let nonce: String?
    let name: String?
}

struct Window {
    let id: CGWindowID
    let pid: pid_t
    let bounds: CGRect
    let name: String
    var key: String { "\(pid):\(id)" }
    var stamp: String { "\(key):\(Int(bounds.width)):\(Int(bounds.height)):\(name)" }
}

func windows() -> [Window] {
    let rows = CGWindowListCopyWindowInfo([.optionOnScreenOnly,.excludeDesktopElements], kCGNullWindowID) as? [Object] ?? []
    return rows.compactMap { row in
        guard row[kCGWindowLayer as String] as? Int == 0,
              let id = row[kCGWindowNumber as String] as? CGWindowID,
              let pid = row[kCGWindowOwnerPID as String] as? pid_t,
              let name = row[kCGWindowOwnerName as String] as? String,
              let rect = row[kCGWindowBounds as String] as? [String:Double],
              let bounds = CGRect(dictionaryRepresentation: rect as CFDictionary),
              bounds.width >= 150, bounds.height >= 90 else { return nil }
        let title = (row[kCGWindowName as String] as? String ?? "").prefix(140)
        return Window(id:id, pid:pid, bounds:bounds, name:title.isEmpty ? name : "\(name) — \(title)")
    }
}

func recognize(_ image: CGImage) throws -> [Object] {
    let request = VNRecognizeTextRequest()
    request.recognitionLevel = .accurate
    request.recognitionLanguages = ["zh-Hans", "en-US", "zh-Hant"]
    request.usesLanguageCorrection = false
    try VNImageRequestHandler(cgImage:image).perform([request])
    return (request.results ?? []).compactMap { observation in
        guard let text = observation.topCandidates(1).first?.string else { return nil }
        let rect = observation.boundingBox
        return ["text":text, "x":rect.minX, "y":1-rect.maxY, "w":rect.width, "h":rect.height]
    }
}

@MainActor
func capture(_ win: Window, fast: Bool) async throws -> Object {
    guard CGPreflightScreenCaptureAccess() || CGRequestScreenCaptureAccess() else { throw fail("screenPermission") }
    // Chromium starts exposing the page tree on the first accessibility
    // request. Give it the capture and OCR interval to populate that tree.
    if !fast && AXIsProcessTrusted() {
        let app=AXUIElementCreateApplication(win.pid)
        AXUIElementSetMessagingTimeout(app,0.15)
        _ = attribute(app,kAXRoleAttribute)
    }
    let content = try await SCShareableContent.excludingDesktopWindows(true,onScreenWindowsOnly:true)
    guard let window = content.windows.first(where: { $0.windowID == win.id && $0.owningApplication?.processID == win.pid })
    else { throw fail("refresh") }
    let filter = SCContentFilter(desktopIndependentWindow:window)
    let config = SCStreamConfiguration()
    let ratio = min(CGFloat(filter.pointPixelScale), 2000/max(win.bounds.width,win.bounds.height))
    config.width = Int(win.bounds.width*ratio)
    config.height = Int(win.bounds.height*ratio)
    config.showsCursor = false
    config.ignoreShadowsSingleWindow = true
    let foreground = NSWorkspace.shared.frontmostApplication?.processIdentifier == win.pid &&
        windows().first(where:{ $0.pid == win.pid })?.id == win.id
    let image = try await SCScreenshotManager.captureImage(contentFilter:filter,configuration:config)
    guard let jpeg = NSBitmapImageRep(cgImage:image).representation(using:.jpeg,properties:[.compressionFactor:0.88])
    else { throw fail("captureFailed") }
    var result:Object = ["stamp":win.stamp, "foreground":foreground, "name":win.name, "width":image.width,
                         "height":image.height, "image":jpeg.base64EncodedString()]
    if !fast {
        // Remember the focused field before OCR. Do not inspect its value.
        result["focused"]=inputBounds(win)
        result["labels"]=try recognize(image)
        result["controls"]=controls(win)
    }
    return result
}

func attribute(_ el: AXUIElement, _ key: String) -> CFTypeRef? {
    var value: CFTypeRef?
    AXUIElementCopyAttributeValue(el,key as CFString,&value)
    return value
}

func inWebPage(_ element: AXUIElement) -> Bool {
    var item = element
    for _ in 0..<48 {
        guard let parent = attribute(item,kAXParentAttribute), CFGetTypeID(parent)==AXUIElementGetTypeID()
        else { break }
        item = parent as! AXUIElement
        let role = attribute(item,kAXRoleAttribute) as? String
        if role == "AXWebArea" { return true }
        if role == kAXWindowRole { break }
    }
    return false
}

func boundsOf(_ item: AXUIElement) -> CGRect? {
    guard let pos = attribute(item,kAXPositionAttribute), let size = attribute(item,kAXSizeAttribute),
          CFGetTypeID(pos)==AXValueGetTypeID(), CFGetTypeID(size)==AXValueGetTypeID() else { return nil }
    var p = CGPoint.zero, s = CGSize.zero
    guard AXValueGetValue(pos as! AXValue,.cgPoint,&p), AXValueGetValue(size as! AXValue,.cgSize,&s)
    else { return nil }
    return CGRect(origin:p,size:s)
}

func matches(_ item: AXUIElement, _ bounds: CGRect) -> Bool {
    guard let frame=boundsOf(item) else { return false }
    let p=frame.origin, s=frame.size
    return abs(p.x-bounds.minX)<3 && abs(p.y-bounds.minY)<3 &&
        abs(s.width-bounds.width)<3 && abs(s.height-bounds.height)<3
}


func targetWindow(_ ax:AXUIElement, _ win:Window) -> AXUIElement? {
    let items=(attribute(ax,kAXWindowsAttribute) as? [AXUIElement] ?? []).filter { matches($0,win.bounds) }
    if items.count==1 { return items[0] }
    let named=items.filter {
        guard let title=attribute($0,kAXTitleAttribute) as? String, !title.isEmpty else { return false }
        return win.name.hasSuffix(" — "+title.prefix(140))
    }
    return named.count==1 ? named[0] : nil
}

func inputBounds(_ win:Window) -> Object? {
    guard AXIsProcessTrusted() else { return nil }
    let app=AXUIElementCreateApplication(win.pid)
    AXUIElementSetMessagingTimeout(app,0.15)
    guard let element=attribute(app,kAXFocusedUIElementAttribute),
          CFGetTypeID(element)==AXUIElementGetTypeID() else { return nil }
    let item=element as! AXUIElement
    guard let role=attribute(item,kAXRoleAttribute) as? String,
          [kAXTextFieldRole,kAXTextAreaRole,kAXComboBoxRole].contains(role),
          let window=attribute(item,kAXWindowAttribute), CFGetTypeID(window)==AXUIElementGetTypeID(),
          matches(window as! AXUIElement,win.bounds), let rect=boundsOf(item),
          rect.width>0, rect.height>0, rect.intersects(win.bounds) else { return nil }
    let bounds=win.bounds
    return ["x":(rect.minX-bounds.minX)/bounds.width,"y":(rect.minY-bounds.minY)/bounds.height,
            "w":rect.width/bounds.width,"h":rect.height/bounds.height]
}

// OCR may combine adjacent buttons into a line. Supplement it with visible
// control names and rectangles. Never query text values or other windows' trees.
func controls(_ win:Window) -> [Object] {
    guard AXIsProcessTrusted() else { return [] }
    let ax=AXUIElementCreateApplication(win.pid)
    AXUIElementSetMessagingTimeout(ax,0.15)
    // Chromium initializes its web accessibility tree on demand.
    _ = attribute(ax,kAXRoleAttribute)
    guard let root=targetWindow(ax,win) else { return [] }
    let roles=["AXButton":"button","AXMenuButton":"button","AXLink":"link","AXCheckBox":"checkbox",
               "AXRadioButton":"option","AXTextField":"input","AXTextArea":"input","AXComboBox":"input",
               "AXPopUpButton":"button","AXTab":"tab","AXSwitch":"switch"]
    let start=ProcessInfo.processInfo.systemUptime
    var result=[Object](), queue=[root], index=0
    while index<queue.count && index<600 && result.count<130 && ProcessInfo.processInfo.systemUptime-start<0.4 {
        let item=queue[index]
        index += 1
        guard let role=attribute(item,kAXRoleAttribute) as? String else { continue }
        if let type=roles[role] {
            guard attribute(item,kAXSubroleAttribute) as? String != kAXSecureTextFieldSubrole,
                  attribute(item,kAXEnabledAttribute) as? Bool != false,
                  let full=boundsOf(item) else { continue }
            let rect=full.intersection(win.bounds)
            guard rect.width>=7,rect.height>=7,rect.height<win.bounds.height*0.55,
                  rect.width*rect.height<win.bounds.width*win.bounds.height*0.2 else { continue }
            let names=type=="input" ? ["AXPlaceholderValue","AXTitle"] : ["AXTitle","AXDescription"]
            let name=names.lazy.compactMap { attribute(item,$0) as? String }.first { !$0.isEmpty && $0.count<145 }
            guard let name, !name.contains("\n") else { continue }
            var visible:AXUIElement?
            guard AXUIElementCopyElementAtPosition(ax,Float(rect.midX),Float(rect.midY),&visible) == .success,
                  var hit=visible else { continue }
            for _ in 0..<6 {
                if CFEqual(hit,item) {
                    result.append(["text":name,"role":type,
                        "x":(rect.minX-win.bounds.minX)/win.bounds.width,"y":(rect.minY-win.bounds.minY)/win.bounds.height,
                        "w":rect.width/win.bounds.width,"h":rect.height/win.bounds.height])
                    break
                }
                guard let parent=attribute(hit,kAXParentAttribute), CFGetTypeID(parent)==AXUIElementGetTypeID() else { break }
                hit=parent as! AXUIElement
            }
        } else if !["AXStaticText","AXImage","AXScrollBar","AXMenu","AXMenuBar"].contains(role) {
            var children:CFArray?
            if AXUIElementCopyAttributeValues(item,kAXChildrenAttribute as CFString,0,100,&children) == .success,
               let next=children as? [AXUIElement] {
                queue.append(contentsOf:next.prefix(max(0,900-queue.count)))
            }
        }
    }
    return result
}

func idleTime() -> TimeInterval {
    let events: [CGEventType] = [.keyDown,.leftMouseDown,.rightMouseDown,.otherMouseDown,.scrollWheel]
    return events.map { CGEventSource.secondsSinceLastEventType(.combinedSessionState,eventType:$0) }.min() ?? 0
}

// A newly opened browser can have a focused DOM field before macOS reports
// an AX focus. Wait for that information only. Never retry an insertion.
@MainActor
func focusedField(_ ax: AXUIElement, _ win: Window, expecting:AXUIElement?=nil) async throws -> AXUIElement {
    let start=ProcessInfo.processInfo.systemUptime
    _ = attribute(ax,kAXRoleAttribute)
    while true {
        let field=attribute(ax,kAXFocusedUIElementAttribute)
        let elapsed=ProcessInfo.processInfo.systemUptime-start
        guard elapsed<3.5, idleTime()>=elapsed,
              NSWorkspace.shared.frontmostApplication?.processIdentifier==win.pid else { throw fail("refresh") }
        if let field, CFGetTypeID(field)==AXUIElementGetTypeID(), expecting.map({CFEqual(field,$0)}) ?? true {
            guard let top=windows().first(where: { $0.pid==win.pid }),
                  top.stamp==win.stamp, top.bounds==win.bounds else { throw fail("refresh") }
            return field as! AXUIElement
        }
        guard elapsed<3 else { throw fail("notEditable") }
        try await Task.sleep(nanoseconds:120_000_000)
    }
}

@MainActor
func focus(_ win: Window) async throws -> AXUIElement {
    let ax = AXUIElementCreateApplication(win.pid)
    let options = [kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String:true]
    guard AXIsProcessTrustedWithOptions(options as CFDictionary) else { throw fail("controlPermission") }
    guard let app = NSRunningApplication(processIdentifier:win.pid) else { throw fail("refresh") }
    if let candidate=targetWindow(ax,win) { AXUIElementPerformAction(candidate,kAXRaiseAction as CFString) }
    app.activate(options:[])
    try await Task.sleep(nanoseconds:250_000_000)
    guard app.isActive, let top = windows().first(where: { $0.pid == win.pid }),
          top.id == win.id, top.bounds == win.bounds, top.stamp == win.stamp else { throw fail("refresh") }
    return ax
}

@MainActor
func point(_ position: CGPoint) async throws {
    let y = (NSScreen.screens.first?.frame.height ?? 0)-position.y
    let panel = NSPanel(contentRect:NSRect(x:position.x-36,y:y-36,width:72,height:72),
        styleMask:[.borderless,.nonactivatingPanel],backing:.buffered,defer:false)
    panel.backgroundColor = .clear
    panel.isOpaque = false
    panel.level = .floating
    panel.ignoresMouseEvents = true
    panel.hasShadow = false
    let ring = NSView(frame:NSRect(x:8,y:8,width:56,height:56))
    ring.wantsLayer = true
    ring.layer?.cornerRadius = 28
    ring.layer?.borderWidth = 5
    ring.layer?.borderColor = NSColor.systemOrange.cgColor
    ring.layer?.backgroundColor = NSColor.systemOrange.withAlphaComponent(0.15).cgColor
    panel.contentView?.addSubview(ring)
    panel.orderFrontRegardless()
    try await Task.sleep(nanoseconds:2_200_000_000)
    panel.orderOut(nil)
}

@MainActor
func act(_ win: Window, _ req: Request) async throws {
    guard req.stamp == win.stamp else { throw fail("refresh") }
    let x = req.x ?? 0.5, y = req.y ?? 0.5
    guard x>0, x<1, y>0, y<1 else { throw fail("refresh") }
    let location = CGPoint(x:win.bounds.minX+x*win.bounds.width, y:win.bounds.minY+y*win.bounds.height)
    if req.op == "point" {
        NSRunningApplication(processIdentifier:win.pid)?.activate(options:[])
        try await Task.sleep(nanoseconds:180_000_000)
        guard windows().first(where:{$0.bounds.contains(location)})?.id == win.id else { throw fail("refresh") }
        try await point(location)
        return
    }
    let ax = try await focus(win)
    guard CGEventSource.flagsState(.combinedSessionState).intersection([.maskShift,.maskControl,.maskAlternate,.maskCommand]).isEmpty
    else { throw fail("modifiers") }
    if req.op == "type" || req.op == "press" {
        let el = try await focusedField(ax,win)
        guard let role = attribute(el,kAXRoleAttribute) as? String,
              [kAXTextFieldRole,kAXTextAreaRole,kAXComboBoxRole].contains(role),
              (attribute(el,kAXSubroleAttribute) as? String) != kAXSecureTextFieldSubrole,
              let window = attribute(el,kAXWindowAttribute), CFGetTypeID(window) == AXUIElementGetTypeID(),
              matches(window as! AXUIElement,win.bounds) else { throw fail("notEditable") }
        if let expected=req.expected {
            guard let rect=boundsOf(el), expected.matches(rect,in:win) else { throw fail("refresh") }
        }
        if req.op == "press" {
            let codes=["Enter":kVK_Return,"Tab":kVK_Tab,"Up":kVK_UpArrow,"Down":kVK_DownArrow,
                       "Left":kVK_LeftArrow,"Right":kVK_RightArrow]
            guard let name=req.key, let code=codes[name] else { throw fail("invalidPlan") }
            guard role != kAXTextAreaRole, attribute(el,kAXEnabledAttribute) as? Bool == true,
                  let focused=attribute(ax,kAXFocusedUIElementAttribute), CFEqual(el,focused),
                  NSWorkspace.shared.frontmostApplication?.processIdentifier==win.pid else { throw fail("notEditable") }
            guard let down=CGEvent(keyboardEventSource:nil,virtualKey:CGKeyCode(code),keyDown:true),
                  let up=CGEvent(keyboardEventSource:nil,virtualKey:CGKeyCode(code),keyDown:false)
            else { throw fail("controlPermission") }
            down.flags=[]
            up.flags=[]
            down.post(tap:.cghidEventTap)
            up.post(tap:.cghidEventTap)
            return
        }
        guard let text = req.text, !text.isEmpty, text.utf16.count <= 500 else { throw fail("notEditable") }
        if let field=req.field {
            guard let rect=boundsOf(el), field.matches(rect,in:win),
                  let value=attribute(el,kAXValueAttribute) as? String, value.isEmpty else { throw fail("notEditable") }
        }
        // AppKit accepts the selected-text attribute directly. Keep native
        // editing independent of the active keyboard layout and input method.
        if !inWebPage(el) {
            guard AXUIElementSetAttributeValue(el,kAXSelectedTextAttribute as CFString,text as CFString) == .success
            else { throw fail("notEditable") }
            return
        }
        // Chromium may report success for AXSelectedText without updating
        // the form. Replace only the selected UTF-16 range via AXValue. This
        // keeps the clipboard and keyboard input method completely untouched.
        guard let original = attribute(el,kAXValueAttribute) as? String,
              let selection = attribute(el,kAXSelectedTextRangeAttribute),
              CFGetTypeID(selection)==AXValueGetTypeID() else { throw fail("notEditable") }
        var range = CFRange()
        guard AXValueGetValue(selection as! AXValue,.cfRange,&range), range.location>=0, range.length>=0,
              range.location<=original.utf16.count, range.length<=original.utf16.count-range.location
        else { throw fail("notEditable") }
        let replacement = (original as NSString).replacingCharacters(
            in:NSRange(location:range.location,length:range.length),with:text)
        guard NSWorkspace.shared.frontmostApplication?.processIdentifier==win.pid,
              let focused = attribute(ax,kAXFocusedUIElementAttribute), CFEqual(focused,el),
              AXUIElementSetAttributeValue(el,kAXValueAttribute as CFString,replacement as CFString) == .success
        else { throw fail("notEditable") }
        try await Task.sleep(nanoseconds:100_000_000)
        guard attribute(el,kAXValueAttribute) as? String == replacement else { throw fail("notEditable") }
        var caret=CFRange(location:range.location+text.utf16.count,length:0)
        if let value=AXValueCreate(.cfRange,&caret) {
            AXUIElementSetAttributeValue(el,kAXSelectedTextRangeAttribute as CFString,value)
        }
        return
    }
    guard windows().first(where:{$0.bounds.contains(location)})?.id == win.id else { throw fail("refresh") }
    var element: AXUIElement?
    var pid: pid_t = 0
    guard AXUIElementCopyElementAtPosition(AXUIElementCreateSystemWide(),Float(location.x),Float(location.y),&element) == .success,
          let element, AXUIElementGetPid(element,&pid) == .success, pid == win.pid else { throw fail("refresh") }
    switch req.op {
    case "click":
        // Voice mode can focus the chosen field, never press whatever
        // control happens to be under the cursor or move the user's pointer.
        if let field=req.field {
            var candidate=element
            for _ in 0..<6 {
                if let rect=boundsOf(candidate), field.matches(rect,in:win),
                   attribute(candidate,kAXRoleAttribute) as? String == kAXTextFieldRole,
                   attribute(candidate,kAXSubroleAttribute) as? String != kAXSecureTextFieldSubrole,
                   attribute(candidate,kAXEnabledAttribute) as? Bool == true {
                    guard AXUIElementSetAttributeValue(candidate,kAXFocusedAttribute as CFString,kCFBooleanTrue) == .success
                    else { throw fail("notEditable") }
                    _ = try await focusedField(ax,win,expecting:candidate)
                    return
                }
                guard let parent=attribute(candidate,kAXParentAttribute), CFGetTypeID(parent)==AXUIElementGetTypeID()
                else { break }
                candidate=parent as! AXUIElement
            }
            throw fail("notEditable")
        }
        guard let down = CGEvent(mouseEventSource:nil,mouseType:.leftMouseDown,mouseCursorPosition:location,mouseButton:.left),
              let up = CGEvent(mouseEventSource:nil,mouseType:.leftMouseUp,mouseCursorPosition:location,mouseButton:.left)
        else { throw fail("controlPermission") }
        down.setIntegerValueField(.mouseEventClickState,value:1)
        up.setIntegerValueField(.mouseEventClickState,value:1)
        down.post(tap:.cghidEventTap)
        up.post(tap:.cghidEventTap)
        // Let the system finish dispatching the synthetic click before the
        // host starts watching the pointer for user takeover.
        try await Task.sleep(nanoseconds:160_000_000)
    case "scroll":
        let amount:Int32 = req.distance=="small" ? 100 : req.distance=="page" ? Int32(win.bounds.height*0.8) : 400
        guard let event = CGEvent(scrollWheelEvent2Source:nil,units:.pixel,wheelCount:1,
             wheel1:req.direction=="up" ? amount : -amount,wheel2:0,wheel3:0) else { throw fail("controlPermission") }
        event.location = location
        event.post(tap:.cghidEventTap)
    default: throw fail("invalidPlan")
    }
}

// A microphone session owns one tap. Rotate recognition requests at utterance
// boundaries without repeatedly opening the device or retaining audio.
final class SpeechInput {
    private var request:SFSpeechAudioBufferRecognitionRequest?
    private let lock=NSLock()
    func connect(_ next:SFSpeechAudioBufferRecognitionRequest?) {
        lock.lock()
        request=next
        lock.unlock()
    }
    func append(_ buffer:AVAudioPCMBuffer) {
        lock.lock()
        request?.append(buffer)
        lock.unlock()
    }
}

@MainActor
final class Voice {
    private let engine=AVAudioEngine()
    private let input=SpeechInput()

    func listen(_ lang:String,continuous:Bool) async throws -> String {
        let allowed = await withCheckedContinuation { continuation in
            SFSpeechRecognizer.requestAuthorization { continuation.resume(returning:$0 == .authorized) }
        }
        guard allowed, await AVCaptureDevice.requestAccess(for:.audio) else { throw fail("micPermission") }
        guard let recognizer=SFSpeechRecognizer(locale:Locale(identifier:lang=="zh" ? "zh-CN":"en-US")),
              recognizer.isAvailable, recognizer.supportsOnDeviceRecognition else { throw fail("noVoice") }
        recognizer.queue = .main
        let node=engine.inputNode, format=engine.inputNode.outputFormat(forBus:0)
        guard format.sampleRate>0 && format.channelCount>0 else { throw fail("noVoice") }
        node.installTap(onBus:0,bufferSize:1024,format:format) { [input] buffer,_ in input.append(buffer) }
        defer { engine.stop(); node.removeTap(onBus:0); input.connect(nil) }
        try engine.start()
        let deadline=ProcessInfo.processInfo.systemUptime+90
        if continuous { emit(["ready":true]) }
        repeat {
            let phrase=try await recognize(recognizer,continuous:continuous)
            if !continuous { return phrase }
            if !phrase.isEmpty { emit(["text":phrase,"final":true]) }
        } while ProcessInfo.processInfo.systemUptime<deadline && getppid() != 1
        return ""
    }

    private func recognize(_ recognizer:SFSpeechRecognizer,continuous:Bool) async throws -> String {
        let request=SFSpeechAudioBufferRecognitionRequest()
        request.requiresOnDeviceRecognition=true
        request.shouldReportPartialResults=true
        let relay=input
        relay.connect(request)
        var task:SFSpeechRecognitionTask?
        defer { input.connect(nil); task?.cancel() }
        return try await withCheckedThrowingContinuation { continuation in
            var finished=false, closing=false, partial="", lastChange=0
            func finish(_ failed:Bool=false) {
                if finished { return }
                finished=true
                if failed || (partial.isEmpty && !continuous) { continuation.resume(throwing:fail("noVoice")) }
                else { continuation.resume(returning:partial) }
            }
            func finalize() {
                if finished || closing { return }
                if !continuous { finish(); return }
                closing=true
                relay.connect(nil)
                request.endAudio()
                // An incomplete hypothesis must never become a final instruction on a timeout.
                DispatchQueue.main.asyncAfter(deadline:.now()+2) { finish(true) }
            }
            task=recognizer.recognitionTask(with:request) { result,error in
                guard !finished else { return }
                if let result {
                    let text=result.bestTranscription.formattedString
                    if !text.isEmpty && text != partial {
                        partial=text
                        if continuous { emit(["text":text,"final":false]) }
                        else { emit(["partial":String(text.prefix(500))]) }
                        lastChange+=1
                        let current=lastChange
                        DispatchQueue.main.asyncAfter(deadline:.now()+(continuous ? 0.85 : 1.1)) {
                            if current==lastChange { finalize() }
                        }
                    }
                    if result.isFinal {
                        if continuous { partial=text }
                        finish()
                        return
                    }
                }
                if error != nil { finish(continuous) }
            }
            DispatchQueue.main.asyncAfter(deadline:.now()+(continuous ? 50:14)) { finalize() }
        }
    }
}

// Live voice control needs new full-resolution stills while SCStream is
// running. Keep both ScreenCaptureKit operations in this process. Exiting a
// second capture process can disconnect the active stream on macOS.
@MainActor
func still(_ request:Request,_ win:Window) async throws -> Object {
    if request.op == "check", request.foreground == true {
        // Focus rings change with activation. Compare in the same state.
        guard win.stamp == request.stamp, windows().first(where: { $0.pid == win.pid })?.id == win.id,
              let front=NSWorkspace.shared.frontmostApplication?.processIdentifier,
              front == request.host || front == win.pid else { throw fail("refresh") }
        if front != win.pid { _ = try await focus(win) }
    }
    return try await capture(win,fast:request.op=="check")
}

// The live surface is display-only. Accessibility, recognition and click
// validation always use a separate still captured when the user pauses.
final class Preview: NSObject, SCStreamOutput, SCStreamDelegate {
    private let context = CIContext(options:[.cacheIntermediates:false])
    private let space = CGColorSpaceCreateDeviceRGB()

    private let output=NSLock()
    private func write(_ data:Data) {
        output.lock()
        defer { output.unlock() }
        do { try FileHandle.standardOutput.write(contentsOf:data) } catch { exit(0) }
    }

    // The pipe can only request a still of the one selected window.
    @MainActor private func readStills(_ win:Window,host:pid_t?) async {
        do {
            for try await line in FileHandle.standardInput.bytes.lines {
                guard getppid()==host, line.utf8.count<=4096,
                      let request=try? JSONDecoder().decode(Request.self,from:Data(line.utf8)),
                      let nonce=request.nonce, request.host==host, request.id==win.key,
                      request.op=="capture" || request.op=="check",
                      let current=windows().first(where:{ $0.key==win.key }) else { exit(1) }
                var response:Object
                do { response=try await still(request,current) }
                catch Failure.reason(let reason) { response=["error":reason] }
                catch { response=["error":"captureFailed"] }
                response["nonce"]=nonce
                var data=try JSONSerialization.data(withJSONObject:response)
                data.append(10)
                write(data)
            }
        } catch { exit(1) }
    }

    func stream(_ stream: SCStream, didStopWithError error: Error) { exit(1) }

    func stream(_ stream: SCStream, didOutputSampleBuffer sample: CMSampleBuffer, of type: SCStreamOutputType) {
        guard type == .screen, sample.isValid, let pixels=sample.imageBuffer,
              let list=CMSampleBufferGetSampleAttachmentsArray(sample,createIfNecessary:false) as? [[SCStreamFrameInfo:Any]],
              let code=list.first?[.status] as? Int, SCFrameStatus(rawValue:code) == .complete else { return }
        autoreleasepool {
            let image = CIImage(cvPixelBuffer:pixels)
            guard let jpeg = context.jpegRepresentation(of:image,colorSpace:space,
                options:[CIImageRepresentationOption(rawValue:kCGImageDestinationLossyCompressionQuality as String):0.74]) else { return }
            var line=jpeg.base64EncodedData()
            line.append(10)
            write(line)
        }
    }

    @MainActor func start(_ win: Window, host: pid_t?) async throws {
        guard CGPreflightScreenCaptureAccess() else { throw fail("screenPermission") }
        let content=try await SCShareableContent.excludingDesktopWindows(true,onScreenWindowsOnly:true)
        guard let item=content.windows.first(where:{ $0.windowID==win.id && $0.owningApplication?.processID==win.pid })
        else { throw fail("refresh") }
        let filter=SCContentFilter(desktopIndependentWindow:item)
        let config=SCStreamConfiguration()
        config.showsCursor=false
        config.capturesAudio=false
        config.queueDepth=3
        config.minimumFrameInterval=CMTime(value:1,timescale:8)
        config.ignoreShadowsSingleWindow=true
        func fit(_ size: CGSize) {
            let ratio=min(CGFloat(filter.pointPixelScale),1280/max(size.width,size.height))
            config.width=max(1,Int(size.width*ratio))
            config.height=max(1,Int(size.height*ratio))
        }
        var size=win.bounds.size
        fit(size)
        let feed=SCStream(filter:filter,configuration:config,delegate:self)
        try feed.addStreamOutput(self,type:.screen,sampleHandlerQueue:DispatchQueue(label:"preview"))
        try await feed.startCapture()
        let reader=Task { await self.readStills(win,host:host) }
        defer { reader.cancel() }
        while getppid()==host, let current=windows().first(where:{ $0.key==win.key }) {
            if current.bounds.size != size {
                size=current.bounds.size
                fit(size)
                try await feed.updateConfiguration(config)
            }
            try await Task.sleep(nanoseconds:400_000_000)
        }
        try? await feed.stopCapture()
        throw fail("refresh")
    }
}

// This dedicated process samples Escape only. Avoid an AppKit launch and
// main-queue timers, which can miss brief presses while other apps have focus.
private func watchEscape(_ host:pid_t) {
    var down=CGEventSource.keyState(.combinedSessionState,key:53)
    var previous:Double?
    emit(["ready":true])
    while getppid()==host {
        let now=CGEventSource.keyState(.combinedSessionState,key:53)
        if now && !down {
            let elapsed=ProcessInfo.processInfo.systemUptime
            if let start=previous, elapsed-start<=1 { emit(["stop":true]); previous=nil }
            else { previous=elapsed }
        }
        down=now
        usleep(6_000)
    }
}

@main
struct Bridge {
    @MainActor static func main() async {
        do {
            guard let line=readLine() else { throw fail("invalidPlan") }
            let request = try JSONDecoder().decode(Request.self,from:Data(line.utf8))
            if request.op == "escape" {
                if let host=request.host { watchEscape(host) }
                return
            }
            _ = NSApplication.shared
            NSApp.setActivationPolicy(.accessory)
            // Only aggregate inactivity and the foreground window are needed
            // to yield to the user. No key listeners or input contents.
            if request.op == "attention" {
                let idle = idleTime()
                let front = NSWorkspace.shared.frontmostApplication?.processIdentifier
                let selected = front == request.host || windows().first(where: { $0.pid == front })?.key == request.id
                reply(["idle":min(max(idle*1000,0),3_600_000),"selected":selected])
            }
            if request.op == "voice" || request.op == "talk" {
                // A crash or force quit cannot send a normal cancellation.
                // Close the microphone even during an unfinished phrase.
                guard let host=request.host, getppid()==host else { return }
                let lifetime=DispatchSource.makeTimerSource(queue:.global(qos:.utility))
                lifetime.setEventHandler { if getppid() != host { _exit(0) } }
                lifetime.schedule(deadline:.now()+0.25,repeating:0.25)
                lifetime.resume()
                defer { lifetime.cancel() }
                let text=try await Voice().listen(request.language ?? "en",continuous:request.op=="talk")
                if request.op=="voice" { reply(["text":text]) }
                return
            }
            let targets = windows().filter { $0.pid != request.host && $0.pid != getpid() }
            if request.op == "list" { reply(["targets":targets.map { ["id":$0.key,"name":$0.name] }]) }
            guard let win = targets.first(where:{$0.key==request.id}) else { throw fail("refresh") }
            if request.op == "activate" {
                guard win.name==request.name else { throw fail("refresh") }
                _ = try await focus(win)
                reply(["ok":true])
            }
            if request.op == "watch" { try await Preview().start(win,host:request.host) }
            if request.op == "capture" || request.op == "check" { reply(try await still(request,win)) }
            if request.op == "locate" {
                guard request.stamp == win.stamp else { throw fail("refresh") }
                _ = try await focus(win)
                reply(["x":Int(win.bounds.minX),"y":Int(win.bounds.minY),
                       "width":Int(win.bounds.width),"height":Int(win.bounds.height)])
            }
            try await act(win,request)
            reply(["ok":true])
        } catch Failure.reason(let code) { reply(["error":code]) }
        catch { reply(["error":"captureFailed"]) }
    }
}
