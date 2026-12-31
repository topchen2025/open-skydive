using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Speech.Recognition;
using System.Text;
using System.Text.Json;
using System.Windows.Automation;
using System.Windows.Forms;

sealed class Reject(string code) : Exception(code);
record FieldBox(double x, double y, double w, double h);
record Request(string op, string? id, int host, string? stamp, string? language,
               double? x, double? y, string? direction, string? distance, string? text, bool? foreground,
               FieldBox? field, FieldBox? expected, string? name, string? key);

static class Bridge
{
    [StructLayout(LayoutKind.Sequential)] struct Rect { public int left, top, right, bottom; }
    [StructLayout(LayoutKind.Sequential)] struct Mouse {
        public int x, y;
        public uint data, flags, time;
        public IntPtr extra;
    }
    [StructLayout(LayoutKind.Sequential)] struct Key {
        public ushort code, scan;
        public uint flags, time;
        public IntPtr extra;
    }
    [StructLayout(LayoutKind.Explicit)] struct Payload {
        [FieldOffset(0)] public Mouse mouse;
        [FieldOffset(0)] public Key key;
    }
    [StructLayout(LayoutKind.Sequential)] struct Input { public uint kind; public Payload payload; }
    delegate bool Visitor(IntPtr h, IntPtr data);
    [DllImport("user32.dll")] static extern bool EnumWindows(Visitor f, IntPtr data);
    [StructLayout(LayoutKind.Sequential)] struct LastInput { public uint size, time; }
    [DllImport("user32.dll")] static extern bool GetLastInputInfo(ref LastInput input);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out Rect r);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out int pid);
    [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int flag, out int value, int size);
    [DllImport("user32.dll")] static extern bool PrintWindow(IntPtr h, IntPtr dc, uint flags);
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr h, uint flags);
    [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(Point pt);
    [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll")] static extern short GetAsyncKeyState(int key);
    [DllImport("user32.dll")] static extern uint SendInput(uint count, Input[] events, int size);

    record Window(IntPtr handle, int pid, Rectangle rect, string name) {
        public string id => $"{pid}:{handle.ToInt64()}";
        public string stamp => $"{id}:{rect.Width}:{rect.Height}:{name}";
    }

    static List<Window> Windows(int host) {
        var list = new List<Window>();
        EnumWindows((h,_) => {
            GetWindowThreadProcessId(h,out int pid);
            if (pid==host || pid==Environment.ProcessId || !IsWindowVisible(h) || IsIconic(h)) return true;
            if (DwmGetWindowAttribute(h,14,out int cloaked,4)==0 && cloaked!=0) return true;
            var title = new StringBuilder(256);
            if (GetWindowText(h,title,256)==0 || !GetWindowRect(h,out Rect r)) return true;
            var bounds = Rectangle.FromLTRB(r.left,r.top,r.right,r.bottom);
            if (bounds.Width>=150 && bounds.Height>=90 && title.ToString()!="Program Manager")
                list.Add(new Window(h,pid,bounds,title.ToString()));
            return true;
        },IntPtr.Zero);
        return list;
    }

    // Only walk the selected window. UI Automation can name a visible
    // toolbar icon even when no text was painted at its position.
    static List<object> Controls(Window win) {
        var list=new List<object>();
        var clock=System.Diagnostics.Stopwatch.StartNew();
        try {
            var walker=TreeWalker.ControlViewWalker;
            var pending=new Queue<AutomationElement>();
            pending.Enqueue(AutomationElement.FromHandle(win.handle));
            int budget=520;
            while (pending.Count>0 && list.Count<130 && budget>0 && clock.ElapsedMilliseconds<430) {
                var parent=pending.Dequeue();
                var child=walker.GetFirstChild(parent);
                while (child!=null && budget-->0 && clock.ElapsedMilliseconds<430) {
                    var info=child.Current;
                    var type=info.ControlType;
                    string role=type==ControlType.Hyperlink?"link":type==ControlType.Button?"button":
                        type==ControlType.CheckBox?"checkbox":type==ControlType.RadioButton?"option":
                        type==ControlType.Edit?"input":type==ControlType.TabItem?"tab":"";
                    if (role!="") {
                        var b=info.BoundingRectangle;
                        if (!info.IsOffscreen && !info.IsPassword && info.IsEnabled &&
                            b.Width>=7 && b.Height>=7 && b.Height<win.rect.Height*0.55 &&
                            b.Width*b.Height<win.rect.Width*win.rect.Height*0.2 &&
                            b.Left>=win.rect.Left && b.Right<=win.rect.Right &&
                            b.Top>=win.rect.Top && b.Bottom<=win.rect.Bottom) {
                            string name=info.Name;
                            if (!string.IsNullOrWhiteSpace(name) && name.Length<145 && !name.Any(char.IsControl)) {
                                list.Add(new {role,text=name,x=(b.Left-win.rect.Left)/win.rect.Width,
                                    y=(b.Top-win.rect.Top)/win.rect.Height,w=b.Width/win.rect.Width,h=b.Height/win.rect.Height});
                            }
                        }
                    } else if (type!=ControlType.Image && type!=ControlType.Text && !info.IsPassword) pending.Enqueue(child);
                    child=walker.GetNextSibling(child);
                }
            }
        } catch { /* A window can change while enumerating. OCR remains available. */ }
        return list;
    }

    // UI Automation can report focus before OCR completes. Keep just the
    // bounds for the selected window so typing can verify its destination.
    static FieldBox? InputBounds(Window win) {
        try {
            if (GetForegroundWindow()!=win.handle) return null;
            var element=AutomationElement.FocusedElement;
            if (element==null) return null;
            var info=element.Current;
            if (info.ProcessId!=win.pid || info.ControlType!=ControlType.Edit || info.IsOffscreen) return null;
            var box=info.BoundingRectangle;
            if (box.IsEmpty || box.Width<=0 || box.Height<=0) return null;
            return new FieldBox((box.Left-win.rect.Left)/win.rect.Width,(box.Top-win.rect.Top)/win.rect.Height,
                box.Width/win.rect.Width,box.Height/win.rect.Height);
        } catch (ElementNotAvailableException) { return null; }
    }

    static object Capture(Window win,bool check,bool preview=false) {
        bool foreground=GetForegroundWindow()==win.handle;
        int width = win.rect.Width, height = win.rect.Height;
        if ((long)width*height>48_000_000) throw new Reject("captureFailed");
        using var full = new Bitmap(width,height,PixelFormat.Format24bppRgb);
        using (var g = Graphics.FromImage(full)) {
            var dc = g.GetHdc();
            try {
                // PW_RENDERFULLCONTENT only. Never fall back to copying another app on top.
                if (!PrintWindow(win.handle,dc,2)) throw new Reject("captureFailed");
            } finally { g.ReleaseHdc(dc); }
        }
        double scale = Math.Min(1.0,(preview?1280.0:2000.0)/Math.Max(width,height));
        using var bitmap = new Bitmap(full,Math.Max(1,(int)(width*scale)),Math.Max(1,(int)(height*scale)));
        using var stream = new MemoryStream();
        var encoder = ImageCodecInfo.GetImageEncoders().First(c => c.FormatID==ImageFormat.Jpeg.Guid);
        using var p = new EncoderParameters(1);
        p.Param[0] = new EncoderParameter(System.Drawing.Imaging.Encoder.Quality,preview?74L:90L);
        bitmap.Save(stream,encoder,p);
        if (preview) return Convert.ToBase64String(stream.ToArray());
        return new {win.stamp,win.name,foreground,focused=check?null:InputBounds(win),controls=check?null:Controls(win),width=bitmap.Width,height=bitmap.Height,image=Convert.ToBase64String(stream.ToArray())};
    }

    // Keep rendering inside the selected HWND. Never capture the monitor or
    // switch to another window when the source closes or is minimized.
    static void Watch(Window selected,int host) {
        using var parent=System.Diagnostics.Process.GetProcessById(host);
        while (!parent.HasExited) {
            var clock=System.Diagnostics.Stopwatch.StartNew();
            var win=Windows(host).FirstOrDefault(w=>w.id==selected.id) ?? throw new Reject("refresh");
            Console.WriteLine((string)Capture(win,true,true));
            Console.Out.Flush();
            int left=125-(int)clock.ElapsedMilliseconds;
            if (left>0) System.Threading.Thread.Sleep(left);
        }
    }

    // Check inactivity without a keyboard hook or any access to typed data.
    static object Attention(Request req) {
        var state=new LastInput {size=(uint)Marshal.SizeOf<LastInput>()};
        var handle=GetForegroundWindow();
        GetWindowThreadProcessId(handle,out int pid);
        bool selected=pid==req.host || $"{pid}:{handle.ToInt64()}"==req.id;
        uint idle=GetLastInputInfo(ref state)?unchecked((uint)Environment.TickCount-state.time):0;
        return new {idle,selected};
    }

    // The escape-only observer never consumes an application keystroke.
    static void Escape(int host) {
        using var parent=System.Diagnostics.Process.GetProcessById(host);
        long previous=-2000;
        bool down=GetAsyncKeyState(27)<0;
        Emit(new {ready=true});
        while (!parent.HasExited) {
            bool current=GetAsyncKeyState(27)<0;
            if (current && !down) {
                long now=Environment.TickCount64;
                if (now-previous<=1000) { Emit(new {stop=true}); previous=-2000; }
                else previous=now;
            }
            down=current;
            System.Threading.Thread.Sleep(8);
        }
    }

    static void Emit(object data) {
        Console.WriteLine(JsonSerializer.Serialize(data));
        Console.Out.Flush();
    }

    static object Voice(string? language,bool continuous,int host) {
        try {
            // Release the audio device even if the caller was force-quit.
            using var parent=System.Diagnostics.Process.GetProcessById(host);
            parent.Exited+=(_,_)=>Environment.Exit(0);
            parent.EnableRaisingEvents=true;
            if (parent.HasExited) throw new Reject("cancelled");
            var culture = new CultureInfo(language=="zh" ? "zh-CN" : "en-US");
            var info = SpeechRecognitionEngine.InstalledRecognizers().FirstOrDefault(r => r.Culture.Equals(culture));
            if (info==null) throw new Reject("noVoice");
            using var engine = new SpeechRecognitionEngine(info);
            engine.LoadGrammar(new DictationGrammar());
            engine.SpeechHypothesized += (_,e) => {
                var text=e.Result.Text;
                if (!string.IsNullOrWhiteSpace(text))
                    if (continuous) Emit(new {text,final=false}); else Emit(new {partial=text});
            };
            engine.EndSilenceTimeout=TimeSpan.FromMilliseconds(950);
            engine.SetInputToDefaultAudioDevice();
            if (continuous) {
                var stopped=new System.Threading.Tasks.TaskCompletionSource<bool>();
                engine.SpeechRecognized += (_,e) => {
                    if (!string.IsNullOrWhiteSpace(e.Result.Text)) Emit(new {text=e.Result.Text,final=true});
                };
                engine.SpeechRecognitionRejected += (_,_) => stopped.TrySetResult(false);
                engine.RecognizeCompleted += (_,e) => stopped.TrySetResult(e.Error==null);
                engine.RecognizeAsync(RecognizeMode.Multiple);
                Emit(new {ready=true});
                if (!stopped.Task.Wait(TimeSpan.FromSeconds(90))) engine.RecognizeAsyncCancel();
                else if (!stopped.Task.Result) throw new Reject("noVoice");
                return new {end=true};
            }
            var result = engine.Recognize(TimeSpan.FromSeconds(14));
            if (result==null || result.Text.Length==0) throw new Reject("noVoice");
            return new {text=result.Text};
        } catch (Reject) { throw; }
          catch (UnauthorizedAccessException) { throw new Reject("micPermission"); }
          catch { throw new Reject("noVoice"); }
    }

    static void Highlight(Point p) {
        using var form = new Form {
            StartPosition=FormStartPosition.Manual, FormBorderStyle=FormBorderStyle.None,
            Bounds=new Rectangle(p.X-34,p.Y-34,68,68), ShowInTaskbar=false,
            TopMost=true, BackColor=Color.Magenta, TransparencyKey=Color.Magenta
        };
        form.Paint += (_,e) => {
            using var pen = new Pen(Color.DarkOrange,5);
            e.Graphics.DrawEllipse(pen,6,6,56,56);
        };
        using var timer = new Timer { Interval=2200 };
        timer.Tick += (_,_)=>form.Close();
        timer.Start();
        Application.Run(form);
    }

    static Input MouseEvent(uint flags,uint data=0) => new() {
        payload=new Payload { mouse=new Mouse { flags=flags, data=data } }
    };
    static Input Unicode(char c,bool up) => new() {
        kind=1,payload=new Payload { key=new Key { scan=c, flags=up ? 6u : 4u } }
    };
    static void Send(Window win, Input[] inputs) {
        if (GetForegroundWindow()!=win.handle) throw new Reject("refresh");
        if (new[]{16,17,18,91,92}.Any(k=>GetAsyncKeyState(k)<0)) throw new Reject("modifiers");
        if (SendInput((uint)inputs.Length,inputs,Marshal.SizeOf<Input>())!=inputs.Length)
            throw new Reject("controlPermission");
    }

    static void Focus(Window win,int host) {
        SetForegroundWindow(win.handle);
        System.Threading.Thread.Sleep(220);
        if (GetForegroundWindow()!=win.handle || !Windows(host).Contains(win)) throw new Reject("refresh");
    }

    static bool SameInput(Window win,AutomationElement element,FieldBox field) {
        var info=element.Current;
        var box=info.BoundingRectangle;
        return info.ProcessId==win.pid && info.ControlType==ControlType.Edit && !info.IsPassword &&
            info.IsEnabled && !info.IsOffscreen && !box.IsEmpty &&
            Math.Abs((box.Left-win.rect.Left)/win.rect.Width-field.x)<0.005 &&
            Math.Abs((box.Top-win.rect.Top)/win.rect.Height-field.y)<0.005 &&
            Math.Abs(box.Width/win.rect.Width-field.w)<0.005 && Math.Abs(box.Height/win.rect.Height-field.h)<0.005;
    }

    static void Act(Window win,Request req) {
        double x=req.x??0.5, y=req.y??0.5;
        if (req.stamp!=win.stamp || !(x>0 && x<1 && y>0 && y<1)) throw new Reject("refresh");
        Focus(win,req.host);
        if (req.op is "type" or "press") {
            var element=AutomationElement.FocusedElement;
            if (element==null || element.Current.ProcessId!=win.pid || element.Current.IsPassword ||
                !element.Current.HasKeyboardFocus || !element.Current.IsEnabled ||
                (element.Current.ControlType!=ControlType.Edit && element.Current.ControlType!=ControlType.Document))
                throw new Reject("notEditable");
            if (req.expected is {} original && !SameInput(win,element,original)) throw new Reject("refresh");
            if (req.op=="press") {
                if (element.Current.ControlType!=ControlType.Edit) throw new Reject("notEditable");
                ushort code=req.key switch {
                    "Enter"=>13,"Tab"=>9,"Left"=>37,"Up"=>38,"Right"=>39,"Down"=>40,
                    _=>throw new Reject("invalidPlan")
                };
                Input KeyEvent(bool up) => new() {
                    kind=1,payload=new Payload { key=new Key { code=code,flags=(up?2u:0u)|(code>=37?1u:0u) } }
                };
                Send(win,[KeyEvent(false),KeyEvent(true)]);
                return;
            }
            if (string.IsNullOrEmpty(req.text) || req.text.Length>500 || req.text.Any(char.IsControl))
                throw new Reject("badText");
            if (req.field is {} field) {
                if (!SameInput(win,element,field) ||
                    !element.TryGetCurrentPattern(ValuePattern.Pattern,out var pattern) ||
                    pattern is not ValuePattern value || value.Current.IsReadOnly || value.Current.Value.Length!=0)
                    throw new Reject("notEditable");
            }
            Send(win,req.text.SelectMany(c=>new[]{Unicode(c,false),Unicode(c,true)}).ToArray());
            return;
        }
        var p=new Point(win.rect.Left+(int)(x*win.rect.Width),win.rect.Top+(int)(y*win.rect.Height));
        if (GetAncestor(WindowFromPoint(p),2)!=win.handle) throw new Reject("refresh");
        if (req.op=="point") { Highlight(p); return; }
        if (req.op=="click" && req.field is {} expected) {
            var el=AutomationElement.FromPoint(new System.Windows.Point(p.X,p.Y));
            for (int i=0; i<6 && el!=null; i++,el=TreeWalker.ControlViewWalker.GetParent(el)) {
                if (!SameInput(win,el,expected)) continue;
                el.SetFocus();
                for (int check=0; check<10 && GetForegroundWindow()==win.handle; check++) {
                    if (el.Current.HasKeyboardFocus) return;
                    System.Threading.Thread.Sleep(50);
                }
                break;
            }
            throw new Reject("notEditable");
        }
        if (!SetCursorPos(p.X,p.Y) || GetAncestor(WindowFromPoint(Cursor.Position),2)!=win.handle || Cursor.Position!=p)
            throw new Reject("refresh");
        switch(req.op) {
            case "click": Send(win,[MouseEvent(2),MouseEvent(4)]); break;
            case "scroll":
                int delta=req.distance switch { "small"=>120, "page"=>840, _=>480 };
                Send(win,[MouseEvent(0x800,unchecked((uint)(req.direction=="up"?delta:-delta)))]);
                break;
            default: throw new Reject("invalidPlan");
        }
    }

    [STAThread]
    static void Main() {
        Application.SetHighDpiMode(HighDpiMode.PerMonitorV2);
        Console.InputEncoding=Console.OutputEncoding=new UTF8Encoding(false);
        object result;
        try {
            var req = JsonSerializer.Deserialize<Request>(Console.In.ReadToEnd()) ?? throw new Reject("invalidPlan");
            if (req.op=="escape") { Escape(req.host); return; }
            if (req.op=="talk") { Voice(req.language,true,req.host); return; }
            if (req.op=="voice") result=Voice(req.language,false,req.host);
            else if (req.op=="attention") result=Attention(req);
            else {
                var windows=Windows(req.host);
                if (req.op=="list") result=new {targets=windows.Select(w=>new {w.id,w.name})};
                else {
                    var win = windows.FirstOrDefault(w=>w.id==req.id) ?? throw new Reject("refresh");
                    if (req.op=="watch") { Watch(win,req.host); return; }
                    // A focused control can be painted differently while the
                    // review window is active. Compare in the original state.
                    if (req.op=="check" && req.foreground==true) {
                        var front=GetForegroundWindow();
                        GetWindowThreadProcessId(front,out int pid);
                        if (req.stamp!=win.stamp || windows.First(w=>w.pid==win.pid)!=win ||
                            (front!=win.handle && pid!=req.host)) throw new Reject("refresh");
                        if (front!=win.handle) Focus(win,req.host);
                    }
                    if (req.op=="capture" || req.op=="check") result=Capture(win,req.op=="check");
                    else if (req.op=="activate") {
                        if (req.name!=win.name) throw new Reject("refresh");
                        Focus(win,req.host);
                        result=new {ok=true};
                    }
                    else if (req.op=="locate") {
                        if (req.stamp!=win.stamp) throw new Reject("refresh");
                        SetForegroundWindow(win.handle);
                        System.Threading.Thread.Sleep(200);
                        if (GetForegroundWindow()!=win.handle || !Windows(req.host).Contains(win)) throw new Reject("refresh");
                        result=new {x=win.rect.Left,y=win.rect.Top,width=win.rect.Width,height=win.rect.Height};
                    } else { Act(win,req); result=new {ok=true}; }
                }
            }
        } catch (Reject e) { result=new {error=e.Message}; }
          catch { result=new {error="captureFailed"}; }
        Console.Write(JsonSerializer.Serialize(result));
    }
}
