// Independent external correctness observer; does not change the frozen timing injector.
using System;
using System.Collections.Generic;
using System.Collections.Concurrent;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;

public static class R10WindowInputMatrix {
    [StructLayout(LayoutKind.Sequential)] struct Keyboard {public ushort vk,scan; public uint flags,time; public UIntPtr extra;}
    [StructLayout(LayoutKind.Sequential)] struct Mouse {public int x,y;public uint data,flags,time;public UIntPtr extra;}
    [StructLayout(LayoutKind.Explicit)] struct Union {[FieldOffset(0)]public Keyboard keyboard;[FieldOffset(0)]public Mouse mouse;}
    [StructLayout(LayoutKind.Sequential)] struct Input {public uint type; public Union data;}
    [DllImport("user32.dll",SetLastError=true)] static extern uint SendInput(uint n,Input[] inputs,int size);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window,out uint pid);
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr window);
    static readonly object gate=new object();
    static readonly JavaScriptSerializer json=new JavaScriptSerializer {MaxJsonLength=16777216};
    static readonly BlockingCollection<Dictionary<string,object>> observed=new BlockingCollection<Dictionary<string,object>>(20000);
    static StreamWriter evidence;
    static Process player;
    static Exception observerError;
    static int PlayerPid;
    static long Tick(Dictionary<string,object> row) {return Convert.ToInt64(row["tick"]);}
    static Dictionary<string,object> Details(Dictionary<string,object> row) {return (Dictionary<string,object>)row["details"];}
    static void Record(object row) {lock(gate) {evidence.WriteLine(json.Serialize(row));evidence.Flush();}}
    static uint ForegroundPid() {uint pid;GetWindowThreadProcessId(GetForegroundWindow(),out pid);return pid;}
    static Input Key(ushort vk,bool pressed) {return new Input {type=1,data=new Union {keyboard=new Keyboard {vk=vk,flags=pressed?0u:2u}}};}
    static void Inject(string operation,Input[] keys,int expectedPid) {
        uint beforePid=ForegroundPid();if(beforePid!=expectedPid)throw new InvalidOperationException("Unexpected foreground before "+operation);
        long before=Stopwatch.GetTimestamp();uint sent=SendInput((uint)keys.Length,keys,Marshal.SizeOf(typeof(Input)));long after=Stopwatch.GetTimestamp();
        uint afterPid=ForegroundPid();
        Record(new {kind="matrix-send-input/1",operation,requested=keys.Length,sent,expectedPid,beforePid,afterPid,qpcBefore=before.ToString(),qpcAfter=after.ToString(),frequency=Stopwatch.Frequency.ToString()});
        if(sent!=keys.Length || afterPid!=expectedPid)throw new InvalidOperationException("Failed or redirected input: "+operation);
    }
    static void Tap(string op,ushort vk) {Inject(op,new Input[]{Key(vk,true),Key(vk,false)},PlayerPid);}
    static Dictionary<string,object> Wait(string stage,Func<Dictionary<string,object>,bool> predicate=null) {
        Stopwatch timer=Stopwatch.StartNew();Dictionary<string,object> row;
        while(timer.ElapsedMilliseconds<30000) {
            if(observerError!=null)throw observerError;
            if(observed.TryTake(out row,50) && (string)row["stage"]==stage && (predicate==null || predicate(row)))return row;
            if(player.HasExited)throw new InvalidOperationException("Player exited before "+stage);
        }
        throw new TimeoutException("No observation: "+stage);
    }
    static void Focus(IntPtr window,int pid,string operation) {
        if(!SetForegroundWindow(window))throw new InvalidOperationException("Cannot focus "+operation);
        Stopwatch timer=Stopwatch.StartNew();
        while(ForegroundPid()!=pid && timer.ElapsedMilliseconds<3000) {Application.DoEvents();Thread.Sleep(1);}
        if(ForegroundPid()!=pid)throw new InvalidOperationException("Focus not acknowledged: "+operation);
        Record(new {kind="matrix-focus/1",operation,expectedPid=pid,foregroundPid=ForegroundPid(),qpc=Stopwatch.GetTimestamp().ToString()});
    }
    static bool Paused(Dictionary<string,object> row) {return (bool)Details(row)["paused"];}
    static string Args(string[] args) {
        var quoted=new List<string>();
        foreach(string arg in args) {
            var b=new System.Text.StringBuilder("\"");int slashes=0;
            foreach(char c in arg) {if(c=='\\'){slashes++;continue;}b.Append('\\',c=='"'?slashes*2+1:slashes);b.Append(c);slashes=0;}
            b.Append('\\',slashes*2);b.Append('"');quoted.Add(b.ToString());
        }
        return string.Join(" ",quoted.ToArray());
    }
    public static void Run(string binary,string[] args,string output,string mode) {
        evidence=new StreamWriter(Path.Combine(output,"matrix.jsonl"),false,new System.Text.UTF8Encoding(false));
        var stdout=new StreamWriter(Path.Combine(output,"stdout.txt"),false,new System.Text.UTF8Encoding(false));
        var stderr=new StreamWriter(Path.Combine(output,"stderr.txt"),false,new System.Text.UTF8Encoding(false));
        player=new Process {StartInfo=new ProcessStartInfo(binary,Args(args)){UseShellExecute=false,CreateNoWindow=true,RedirectStandardOutput=true,RedirectStandardError=true}};
        player.OutputDataReceived+=delegate(object sender,DataReceivedEventArgs e){if(e.Data!=null){stdout.WriteLine(e.Data);stdout.Flush();}};
        player.ErrorDataReceived+=delegate(object sender,DataReceivedEventArgs e){
            if(e.Data==null)return;stderr.WriteLine(e.Data);stderr.Flush();
            try {
                if(!e.Data.StartsWith("{"))return;
                Dictionary<string,object> row;lock(gate){row=json.Deserialize<Dictionary<string,object>>(e.Data);}
                if(row.ContainsKey("kind") && (string)row["kind"]=="native-window-input-trace/1" && !observed.TryAdd(row))throw new InvalidOperationException("Observer queue limit");
            } catch(Exception error){observerError=error;}
        };
        bool launched=false,dDown=false,altDown=false;Form sink=null;
        try {
            player.Start();launched=true;PlayerPid=player.Id;player.BeginOutputReadLine();player.BeginErrorReadLine();
            File.WriteAllText(Path.Combine(output,"process.json"),json.Serialize(new {pid=PlayerPid,observerPid=Process.GetCurrentProcess().Id,binary,mode}));
            Wait("configured");Stopwatch timer=Stopwatch.StartNew();IntPtr window;
            do{player.Refresh();window=player.MainWindowHandle;if(window!=IntPtr.Zero)break;Thread.Sleep(10);}while(timer.ElapsedMilliseconds<30000 && !player.HasExited);
            if(window==IntPtr.Zero)throw new InvalidOperationException("No Player window");
            Focus(window,PlayerPid,"player-initial");Thread.Sleep(100);
            Tap("resume",0x75);Wait("hold-started");
            if(mode=="overload") {
                var keys=new Input[257];for(int i=0;i<keys.Length;i++)keys[i]=Key(0x44,i%2==0);
                dDown=true;Inject("ordered257",keys,PlayerPid);
                Wait("input-decision",r=>!(bool)Details(r)["accepted"]);
                Tap("pause",0x75);Wait("control",Paused);
                Tap("cancel",0x77);Wait("cancel-completed");
                Inject("terminal-D-release",new Input[]{Key(0x44,false)},PlayerPid);dDown=false;
                Wait("input-decision",r=>!(bool)Details(r)["accepted"]);
            } else if(mode=="focus-step") {
                dDown=true;Inject("D-press",new Input[]{Key(0x44,true)},PlayerPid);
                Wait("input-decision",r=>(bool)Details(r)["accepted"]);
                Tap("pause",0x75);Wait("control",Paused);
                Wait("inputs-committed",r=>Tick(r)==120);
                Tap("step-press",0x76);Wait("inputs-committed",r=>Tick(r)==121);
                sink=new Form {Text="R10 owned focus observer",ShowInTaskbar=false,Width=320,Height=120};sink.Show();Application.DoEvents();
                int owner=Process.GetCurrentProcess().Id;Focus(sink.Handle,owner,"observer-sink");Thread.Sleep(100);
                Inject("D-release-to-sink",new Input[]{Key(0x44,false)},owner);dDown=false;
                Focus(window,PlayerPid,"player-return");Thread.Sleep(100);
                Tap("step-focus-release",0x76);Wait("inputs-committed",r=>Tick(r)==122);Thread.Sleep(100);
            } else throw new InvalidOperationException("Unsupported matrix case");
            altDown=true;Inject("cleanup-alt",new Input[]{Key(0x12,true)},PlayerPid);
            Inject("cleanup-close",new Input[]{Key(0x73,true)},PlayerPid);
            Inject("cleanup-alt-release",new Input[]{Key(0x12,false)},PlayerPid);altDown=false;
            if(!player.WaitForExit(30000))throw new TimeoutException("Player close timeout");player.WaitForExit();
            if(observerError!=null)throw observerError;
            File.WriteAllText(Path.Combine(output,"exit.json"),json.Serialize(new {code=player.ExitCode,signal=(string)null}));
            if(player.ExitCode!=0)throw new InvalidOperationException("Player failure");
        } catch(Exception error) {Record(new {kind="matrix-error/1",error=error.ToString()});throw;}
        finally {
            // Release only modifiers/keys introduced by this test, even on failure.
            if(dDown || altDown) {var keys=new List<Input>();if(dDown)keys.Add(Key(0x44,false));if(altDown)keys.Add(Key(0x12,false));uint sent=SendInput((uint)keys.Count,keys.ToArray(),Marshal.SizeOf(typeof(Input)));Record(new {kind="matrix-emergency-release/1",requested=keys.Count,sent});}
            if(launched && !player.HasExited){player.Kill();player.WaitForExit();Record(new {kind="matrix-watchdog/1",pid=PlayerPid});}
            if(sink!=null)sink.Dispose();stdout.Dispose();stderr.Dispose();evidence.Dispose();player.Dispose();observed.Dispose();
        }
    }
}
