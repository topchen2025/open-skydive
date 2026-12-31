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
record Request(string op, string? id, int host, string? stamp, string? language,
               double? x, double? y, string? direction, string? text);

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

    static object Capture(Window win) {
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
        double scale = Math.Min(1.0,2000.0/Math.Max(width,height));
        using var bitmap = new Bitmap(full,(int)(width*scale),(int)(height*scale));
        using var stream = new MemoryStream();
        var encoder = ImageCodecInfo.GetImageEncoders().First(c => c.FormatID==ImageFormat.Jpeg.Guid);
        using var p = new EncoderParameters(1);
        p.Param[0] = new EncoderParameter(System.Drawing.Imaging.Encoder.Quality,90L);
        bitmap.Save(stream,encoder,p);
        return new {win.stamp,width=bitmap.Width,height=bitmap.Height,image=Convert.ToBase64String(stream.ToArray())};
    }

    static object Voice(string? language) {
        try {
            var culture = new CultureInfo(language=="zh" ? "zh-CN" : "en-US");
            var info = SpeechRecognitionEngine.InstalledRecognizers().FirstOrDefault(r => r.Culture.Equals(culture));
            if (info==null) throw new Reject("noVoice");
            using var engine = new SpeechRecognitionEngine(info);
            engine.LoadGrammar(new DictationGrammar());
            engine.SetInputToDefaultAudioDevice();
            var result = engine.Recognize(TimeSpan.FromSeconds(7));
            if (result==null || result.Text.Length==0) throw new Reject("noVoice");
            return new {text=result.Text};
        } catch (UnauthorizedAccessException) { throw new Reject("micPermission"); }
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

    static void Act(Window win,Request req) {
        double x=req.x??0.5, y=req.y??0.5;
        if (req.stamp!=win.stamp || !(x>0 && x<1 && y>0 && y<1)) throw new Reject("refresh");
        SetForegroundWindow(win.handle);
        System.Threading.Thread.Sleep(220);
        if (GetForegroundWindow()!=win.handle || !Windows(req.host).Contains(win)) throw new Reject("refresh");
        if (req.op=="type") {
            if (string.IsNullOrEmpty(req.text) || req.text.Length>500 || req.text.Any(char.IsControl))
                throw new Reject("badText");
            var element=AutomationElement.FocusedElement;
            if (element==null || element.Current.ProcessId!=win.pid || element.Current.IsPassword ||
                !element.Current.HasKeyboardFocus || !element.Current.IsEnabled ||
                (element.Current.ControlType!=ControlType.Edit && element.Current.ControlType!=ControlType.Document))
                throw new Reject("notEditable");
            Send(win,req.text.SelectMany(c=>new[]{Unicode(c,false),Unicode(c,true)}).ToArray());
            return;
        }
        var p=new Point(win.rect.Left+(int)(x*win.rect.Width),win.rect.Top+(int)(y*win.rect.Height));
        if (GetAncestor(WindowFromPoint(p),2)!=win.handle) throw new Reject("refresh");
        if (req.op=="point") { Highlight(p); return; }
        if (!SetCursorPos(p.X,p.Y) || GetAncestor(WindowFromPoint(Cursor.Position),2)!=win.handle || Cursor.Position!=p)
            throw new Reject("refresh");
        switch(req.op) {
            case "click": Send(win,[MouseEvent(2),MouseEvent(4)]); break;
            case "scroll": Send(win,[MouseEvent(0x800,req.direction=="up" ? 480u : unchecked((uint)-480))]); break;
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
            if (req.op=="voice") result=Voice(req.language);
            else {
                var windows=Windows(req.host);
                if (req.op=="list") result=new {targets=windows.Select(w=>new {w.id,w.name})};
                else {
                    var win = windows.FirstOrDefault(w=>w.id==req.id) ?? throw new Reject("refresh");
                    if (req.op=="capture" || req.op=="check") result=Capture(win);
                    else { Act(win,req); result=new {ok=true}; }
                }
            }
        } catch (Reject e) { result=new {error=e.Message}; }
          catch { result=new {error="captureFailed"}; }
        Console.Write(JsonSerializer.Serialize(result));
    }
}
