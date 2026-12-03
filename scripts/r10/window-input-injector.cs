// External Windows diagnostic. Never linked into the Player or gameplay SDK.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;
using System.Web.Script.Serialization;

public static class R10WindowInputInjector {
    [StructLayout(LayoutKind.Sequential)] struct Keyboard {
        public ushort vk, scan; public uint flags, time; public UIntPtr extra;
    }
    [StructLayout(LayoutKind.Explicit)] struct InputUnion {
        [FieldOffset(0)] public Keyboard keyboard;
        // MOUSEINPUT is the largest member: 32 bytes on x64, 24 on x86.
        [FieldOffset(0)] public Mouse mouse;
    }
    [StructLayout(LayoutKind.Sequential)] struct Mouse {
        public int x, y; public uint data, flags, time; public UIntPtr extra;
    }
    [StructLayout(LayoutKind.Sequential)] struct Input { public uint type; public InputUnion data; }
    [DllImport("user32.dll", SetLastError=true)] static extern uint SendInput(uint count, Input[] inputs, int size);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out uint pid);
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr window);
    [DllImport("kernel32.dll")] static extern void GetSystemTimePreciseAsFileTime(out long time);
    static readonly object gate = new object();
    static readonly JavaScriptSerializer json = new JavaScriptSerializer { MaxJsonLength = 16777216 };
    static StreamWriter evidence;
    static Process player;
    static Exception failure;
    static int started, cancelled;
    static Thread schedule;
    static readonly ManualResetEvent configured = new ManualResetEvent(false);
    const long FileTimeUnixEpoch = 116444736000000000L;
    static long UnixNs() { long value; GetSystemTimePreciseAsFileTime(out value); return checked((value-FileTimeUnixEpoch)*100L); }
    static void Record(object row) { lock(gate) { evidence.WriteLine(json.Serialize(row)); evidence.Flush(); } }
    static void RequireTarget() {
        uint pid; GetWindowThreadProcessId(GetForegroundWindow(), out pid);
        if(pid != player.Id) throw new InvalidOperationException("Foreground window is not the isolated Player; injection aborted.");
    }
    static void Inject(string operation, ushort vk, bool pressed, long deadlineQpc, long holdUnixNs) {
        RequireTarget();
        Input key = new Input { type=1, data=new InputUnion { keyboard=new Keyboard { vk=vk, flags=pressed ? 0u : 2u } } };
        long beforeNs=UnixNs(), beforeQpc=Stopwatch.GetTimestamp(), beforeAfterNs=UnixNs();
        uint sent=SendInput(1, new Input[] {key}, Marshal.SizeOf(typeof(Input)));
        long afterBeforeNs=UnixNs(), afterQpc=Stopwatch.GetTimestamp(), afterNs=UnixNs();
        Record(new {kind="windows-send-input/1", operation, vk, pressed, pid=player.Id,
            unixBeforeNs=beforeNs.ToString(), unixAfterNs=afterNs.ToString(),
            beforeClock=new {unixBeforeNs=beforeNs.ToString(),unixAfterNs=beforeAfterNs.ToString()},
            afterClock=new {unixBeforeNs=afterBeforeNs.ToString(),unixAfterNs=afterNs.ToString()},
            qpcBefore=beforeQpc.ToString(), qpcAfter=afterQpc.ToString(), deadlineQpc=deadlineQpc.ToString(),
            holdUnixNs=holdUnixNs.ToString(), sent, error=sent==1 ? 0 : Marshal.GetLastWin32Error()});
        if(sent!=1) throw new InvalidOperationException("SendInput failed.");
    }
    static void WaitUntil(long deadline) {
        while(Stopwatch.GetTimestamp()<deadline) {
            if(Volatile.Read(ref cancelled)!=0) throw new OperationCanceledException();
            // Only the frozen 40ms injection window spins. Sleep(1) has a
            // platform timer quantum and can overshoot the 10ms deadlines.
            Thread.SpinWait(64);
        }
    }
    static void RunSchedule(long holdUnixNs, bool close) {
        try {
            long utcBefore=UnixNs(), qpc=Stopwatch.GetTimestamp(), utcAfter=UnixNs();
            long midpoint=utcBefore+(utcAfter-utcBefore)/2;
            Record(new {kind="clock-anchor/1", unixBeforeNs=utcBefore.ToString(), unixAfterNs=utcAfter.ToString(), qpc=qpc.ToString(), frequency=Stopwatch.Frequency.ToString(), holdUnixNs=holdUnixNs.ToString()});
            long origin=qpc+(long)Math.Round((holdUnixNs-midpoint)*(double)Stopwatch.Frequency/1e9);
            int[] offsets={10,20,30,40};
            for(int i=0;i<offsets.Length;i++) {
                long deadline=origin+(long)Math.Round(offsets[i]*(double)Stopwatch.Frequency/1000);
                WaitUntil(deadline);
                if(i==0) Inject("press",0x44,true,deadline,holdUnixNs);
                else if(i==1) Inject("release",0x44,false,deadline,holdUnixNs);
                else if(i==2) { Inject("pause",0x75,true,deadline,holdUnixNs); Inject("pause-release",0x75,false,deadline,holdUnixNs); }
                else if(close) {
                    Inject("alt-down",0x12,true,deadline,holdUnixNs);
                    try { Inject("close",0x73,true,deadline,holdUnixNs); }
                    finally {
                        // Always release test-injected Alt, even if the window exits.
                        Input up = new Input { type=1, data=new InputUnion { keyboard=new Keyboard {vk=0x12,flags=2} } };
                        uint sent=SendInput(1,new Input[]{up},Marshal.SizeOf(typeof(Input)));
                        Record(new {kind="modifier-release/1",vk=0x12,sent});
                    }
                } else { Inject("cancel",0x77,true,deadline,holdUnixNs); Inject("cancel-release",0x77,false,deadline,holdUnixNs); }
            }
        } catch(Exception error) { failure=error; Record(new {kind="injector-error/1",error=error.ToString()}); }
    }
    public static void Run(string binary, string[] args, string output, bool close) {
        // Explicit escaping below avoids interpolating arguments into shell code.
        var quoted = new List<string>();
        foreach(string arg in args) {
            var text=new System.Text.StringBuilder("\""); int slashes=0;
            foreach(char c in arg) { if(c=='\\') {slashes++;continue;} if(c=='\"') {text.Append('\\',slashes*2+1);text.Append(c);} else {text.Append('\\',slashes);text.Append(c);} slashes=0; }
            text.Append('\\',slashes*2);text.Append('"');quoted.Add(text.ToString());
        }
        evidence=new StreamWriter(Path.Combine(output,"injection.jsonl"),false,new System.Text.UTF8Encoding(false));
        var stdout=new StreamWriter(Path.Combine(output,"stdout.txt"),false,new System.Text.UTF8Encoding(false));
        var stderr=new StreamWriter(Path.Combine(output,"stderr.txt"),false,new System.Text.UTF8Encoding(false));
        player=new Process {StartInfo=new ProcessStartInfo(binary,string.Join(" ",quoted.ToArray())) {UseShellExecute=false,CreateNoWindow=true,RedirectStandardOutput=true,RedirectStandardError=true}};
        player.OutputDataReceived += delegate(object sender, DataReceivedEventArgs e) { if(e.Data!=null) {stdout.WriteLine(e.Data);stdout.Flush();} };
        player.ErrorDataReceived += delegate(object sender, DataReceivedEventArgs e) {
            if(e.Data==null) return; stderr.WriteLine(e.Data);stderr.Flush();
            try {
                if(!e.Data.StartsWith("{")) return;
                Dictionary<string,object> row;
                lock(gate) { row=json.Deserialize<Dictionary<string,object>>(e.Data); }
                if(!row.ContainsKey("kind") || (string)row["kind"]!="native-window-input-trace/1") return;
                if((string)row["stage"]=="configured") configured.Set();
                if((string)row["stage"]=="hold-started" && Interlocked.Exchange(ref started,1)==0) {
                    var bridge=(Dictionary<string,object>)row["clockBridge"];
                    long before=long.Parse((string)bridge["unixBeforeNs"]),after=long.Parse((string)bridge["unixAfterNs"]);
                    schedule=new Thread(()=>RunSchedule(before+(after-before)/2,close));schedule.Start();
                }
            } catch(Exception error) { failure=error; Record(new {kind="observer-error/1",error=error.ToString()}); }
        };
        bool launched=false;
        try {
            player.Start();launched=true;player.BeginOutputReadLine();player.BeginErrorReadLine();
            File.WriteAllText(Path.Combine(output,"process.json"),json.Serialize(new {pid=player.Id,binary,inputSource="external Windows SendInput",observer="QPC + precise UTC brackets"}));
            if(!configured.WaitOne(30000)) throw new TimeoutException("Player probe did not configure.");
            Stopwatch waiting=Stopwatch.StartNew();IntPtr window;
            do {player.Refresh();window=player.MainWindowHandle;if(window!=IntPtr.Zero)break;Thread.Sleep(10);} while(waiting.ElapsedMilliseconds<30000 && !player.HasExited);
            if(window==IntPtr.Zero || !SetForegroundWindow(window)) throw new InvalidOperationException("Cannot focus isolated Player window.");
            Thread.Sleep(100);RequireTarget();
            Inject("resume",0x75,true,0,0);Inject("resume-release",0x75,false,0,0);
            if(!close) {
                waiting.Restart();
                while(Volatile.Read(ref started)==0 && !player.HasExited && waiting.ElapsedMilliseconds<30000) Thread.Sleep(10);
                if(schedule!=null) schedule.Join(5000);
                Thread.Sleep(500);
                if(failure!=null) throw failure;
                RequireTarget();Inject("cleanup-alt-down",0x12,true,0,0);
                try {Inject("cleanup-close",0x73,true,0,0);}
                finally {
                    Input up=new Input {type=1,data=new InputUnion {keyboard=new Keyboard {vk=0x12,flags=2}}};
                    uint sent=SendInput(1,new Input[]{up},Marshal.SizeOf(typeof(Input)));
                    Record(new {kind="modifier-release/1",vk=0x12,sent});
                }
            }
            if(!player.WaitForExit(30000)) throw new TimeoutException("Player failed to exit.");
            player.WaitForExit();
            if(schedule!=null) schedule.Join(5000);
            if(Volatile.Read(ref started)!=1) throw new InvalidOperationException("Hold was never observed.");
            if(failure!=null) throw failure;
            File.WriteAllText(Path.Combine(output,"exit.json"),json.Serialize(new {code=player.ExitCode,signal=(string)null}));
            if(player.ExitCode!=0) throw new InvalidOperationException("Player exited unsuccessfully.");
        } finally {
            Volatile.Write(ref cancelled,1);
            if(schedule!=null) schedule.Join(5000);
            if(launched && !player.HasExited) {player.Kill();player.WaitForExit();Record(new {kind="watchdog-termination/1",pid=player.Id});}
            stdout.Dispose();stderr.Dispose();evidence.Dispose();player.Dispose();
        }
    }
}
