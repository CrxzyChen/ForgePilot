using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json;

public static class R16NativeGpuEtl {
    [StructLayout(LayoutKind.Sequential)] struct Options {
        public uint Modes;
        public IntPtr EventCallback, EventContext, BufferCallback, BufferContext;
    }
    [StructLayout(LayoutKind.Sequential)] struct Descriptor {
        public ulong PropertyName;
        public uint ArrayIndex, Reserved;
    }
    [StructLayout(LayoutKind.Explicit, Size=112)] struct Record {
        [FieldOffset(0)] public ushort HeaderSize;
        [FieldOffset(4)] public ushort Flags;
        [FieldOffset(8)] public uint ThreadId;
        [FieldOffset(12)] public uint HeaderPid;
        [FieldOffset(16)] public long Timestamp;
        [FieldOffset(24)] public Guid Provider;
        [FieldOffset(40)] public ushort Id;
        [FieldOffset(42)] public byte Version;
        [FieldOffset(45)] public byte Opcode;
        [FieldOffset(46)] public ushort Task;
        [FieldOffset(86)] public ushort DataSize;
        [FieldOffset(96)] public IntPtr Data;
    }
    [UnmanagedFunctionPointer(CallingConvention.Winapi)] delegate void EventCallback(IntPtr record);
    [UnmanagedFunctionPointer(CallingConvention.Winapi)] delegate bool BufferCallback(IntPtr buffer, uint size, IntPtr info, IntPtr context);
    [DllImport("sechost.dll", CharSet=CharSet.Unicode, SetLastError=true)] static extern ulong OpenTraceFromFile(string path, ref Options options, IntPtr header);
    [DllImport("sechost.dll")] static extern uint ProcessTrace([In] ulong[] handles, uint count, IntPtr begin, IntPtr end);
    [DllImport("sechost.dll")] static extern uint CloseTrace(ulong handle);
    [DllImport("tdh.dll")] static extern uint TdhGetEventInformation(IntPtr record, uint contexts, IntPtr context, IntPtr info, ref uint size);
    [DllImport("tdh.dll")] static extern uint TdhGetPropertySize(IntPtr record, uint contexts, IntPtr context, uint count, ref Descriptor descriptor, out uint size);
    [DllImport("tdh.dll")] static extern uint TdhGetProperty(IntPtr record, uint contexts, IntPtr context, uint count, ref Descriptor descriptor, uint size, [Out] byte[] value);

    static byte[] Bytes(IntPtr pointer, int size) {
        if(size<0 || size>1048576) throw new Exception("NATIVE_BYTES_BOUND");
        byte[] bytes=new byte[size];
        if(size>0) Marshal.Copy(pointer,bytes,0,size);
        return bytes;
    }
    static uint U32(IntPtr pointer,int offset) { return unchecked((uint)Marshal.ReadInt32(pointer,offset)); }
    static string Name(IntPtr info,uint bytes,uint offset) {
        if(offset==0 || offset>=bytes || (offset&1)!=0) throw new Exception("INVALID_METADATA_NAME");
        int available=checked((int)(bytes-offset));
        byte[] data=Bytes(IntPtr.Add(info,checked((int)offset)),available);
        int length=0;
        while(length+1<data.Length && (data[length]!=0 || data[length+1]!=0)) length+=2;
        if(length+1>=data.Length) throw new Exception("UNTERMINATED_METADATA_NAME");
        return Encoding.Unicode.GetString(data,0,length);
    }

    public static string Run(string path,string output,bool rawClock) {
        if(IntPtr.Size!=8 || Marshal.SizeOf<Options>()!=40 || Marshal.SizeOf<Record>()!=112 || Marshal.SizeOf<Descriptor>()!=16) throw new Exception("UNSUPPORTED_ABI");
        Directory.CreateDirectory(output);
        string rawPath=Path.Combine(output,"gpu-events.json-lines");
        string schemaPath=Path.Combine(output,"schemas.json");
        string resultPath=Path.Combine(output,"native-result.json");
        foreach(string p in new[]{rawPath,schemaPath,resultPath}) if(File.Exists(p)) throw new Exception("REFUSE_OVERWRITE");
        Guid dxgi=new Guid("ca11c036-0102-4a2d-a6ad-f03cfed5d3c9");
        Guid dxg=new Guid("802ec45a-1e99-4b83-9920-87c98277ba9d");
        var tasks=new HashSet<ushort>{6,8,9,18,19,20,108,141,255};
        long total=0,selected=0,buffers=0;
        string failure=null;
        uint playback=uint.MaxValue,closed=uint.MaxValue;
        var groups=new Dictionary<string,long>();
        var schemas=new Dictionary<string,object>();
        var watch=Stopwatch.StartNew();
        IntPtr header=Marshal.AllocHGlobal(280);
        ulong handle=ulong.MaxValue;
        EventCallback eventCallback=null;
        BufferCallback bufferCallback=null;
        byte[] headerBytes=null;
        using(var stream=new FileStream(rawPath,FileMode.CreateNew,FileAccess.Write,FileShare.Read))
        using(var writer=new StreamWriter(stream,new UTF8Encoding(false))) {
            eventCallback=(IntPtr ptr)=> {
                total++;
                if(failure!=null) return;
                try {
                    Record record=Marshal.PtrToStructure<Record>(ptr);
                    if(record.Provider!=dxgi && (record.Provider!=dxg || !tasks.Contains(record.Task))) return;
                    // EVENT_HEADER.Size is the event record's byte count, not
                    // sizeof(EVENT_HEADER). Classic records carry variable data.
                    if(record.HeaderSize<record.DataSize || (record.DataSize>0 && record.Data==IntPtr.Zero))
                        throw new Exception("EVENT_RECORD_DATA_RANGE:"+record.HeaderSize+":"+record.DataSize);
                    selected++;
                    string key=record.Provider+":"+record.Id+":"+record.Version+":"+record.Opcode+":"+record.Task;
                    groups[key]=groups.ContainsKey(key)?groups[key]+1:1;
                    uint infoSize=0;
                    uint status=TdhGetEventInformation(ptr,0,IntPtr.Zero,IntPtr.Zero,ref infoSize);
                    if(status!=122 || infoSize<112 || infoSize>1048576) throw new Exception("TDH_INFO_SIZE:"+status+":"+infoSize);
                    IntPtr info=Marshal.AllocHGlobal(checked((int)infoSize));
                    try {
                        status=TdhGetEventInformation(ptr,0,IntPtr.Zero,info,ref infoSize);
                        if(status!=0) throw new Exception("TDH_INFO:"+status);
                        uint count=U32(info,100),top=U32(info,104);
                        if(top>count || count>256 || 112+count*24>infoSize) throw new Exception("TDH_PROPERTY_LAYOUT");
                        string encodedInfo=Convert.ToBase64String(Bytes(info,checked((int)infoSize)));
                        var properties=new List<object>();
                        for(uint index=0;index<top;index++) {
                            int offset=checked(112+(int)index*24);
                            uint flags=U32(info,offset),nameOffset=U32(info,offset+4);
                            string name=Name(info,infoSize,nameOffset);
                            if((flags&1)!=0) {
                                properties.Add(new {name,flags,unsupported="STRUCT_PROPERTY",metadataOffset=offset});
                                continue;
                            }
                            Descriptor descriptor=new Descriptor{PropertyName=unchecked((ulong)IntPtr.Add(info,checked((int)nameOffset)).ToInt64()),ArrayIndex=uint.MaxValue};
                            uint size;
                            status=TdhGetPropertySize(ptr,0,IntPtr.Zero,1,ref descriptor,out size);
                            if(status!=0 || size>65535) throw new Exception("TDH_PROPERTY_SIZE:"+name+":"+status+":"+size);
                            byte[] value=new byte[size];
                            if(size>0) {
                                status=TdhGetProperty(ptr,0,IntPtr.Zero,1,ref descriptor,size,value);
                                if(status!=0) throw new Exception("TDH_PROPERTY:"+name+":"+status);
                            }
                            properties.Add(new {name,flags,inType=unchecked((ushort)Marshal.ReadInt16(info,offset+8)),outType=unchecked((ushort)Marshal.ReadInt16(info,offset+10)),bytes=size,rawBase64=Convert.ToBase64String(value)});
                        }
                        if(!schemas.ContainsKey(key)) schemas[key]=new {provider=record.Provider.ToString(),id=record.Id,version=record.Version,opcode=record.Opcode,task=record.Task,decodingSource=U32(info,48),propertyCount=count,topLevelPropertyCount=top,infoBase64=encodedInfo};
                        writer.WriteLine(JsonSerializer.Serialize(new {index=total-1,provider=record.Provider.ToString(),id=record.Id,version=record.Version,opcode=record.Opcode,task=record.Task,recordBytes=record.HeaderSize,headerFlags=record.Flags,headerPid=record.HeaderPid,threadId=record.ThreadId,timestamp=record.Timestamp.ToString(),dataBytes=record.DataSize,rawBase64=Convert.ToBase64String(Bytes(record.Data,record.DataSize)),metadataBase64=encodedInfo,properties}));
                    } finally {Marshal.FreeHGlobal(info);}
                } catch(Exception error) {failure=error.ToString();}
            };
            bufferCallback=(IntPtr ptr,uint size,IntPtr info,IntPtr context)=> {
                buffers++;
                if(watch.Elapsed.TotalSeconds>180 && failure==null) failure="OFFLINE_NATIVE_PLAYBACK_TIMEOUT:180";
                return failure==null;
            };
            try {
                Options options=new Options{Modes=rawClock?1u:0u,EventCallback=Marshal.GetFunctionPointerForDelegate(eventCallback),BufferCallback=Marshal.GetFunctionPointerForDelegate(bufferCallback)};
                handle=OpenTraceFromFile(path,ref options,header);
                if(handle==ulong.MaxValue) throw new Exception("OPEN_TRACE:"+Marshal.GetLastWin32Error());
                headerBytes=Bytes(header,280);
                playback=ProcessTrace(new[]{handle},1,IntPtr.Zero,IntPtr.Zero);
                if(playback!=0 && failure==null) failure="PROCESS_TRACE:"+playback;
            } catch(Exception error) {failure=error.ToString();}
            finally {
                if(handle!=ulong.MaxValue) {closed=CloseTrace(handle);if(closed!=0) failure=(failure??"")+";CLOSE_TRACE:"+closed;}
                Marshal.FreeHGlobal(header);
                GC.KeepAlive(eventCallback);GC.KeepAlive(bufferCallback);
            }
        }
        File.WriteAllText(schemaPath,JsonSerializer.Serialize(schemas),new UTF8Encoding(false));
        string result=JsonSerializer.Serialize(new {identity="r16-native-gpu-etl/1",status=failure==null?"DECODED_NOT_QUALIFIED":"FAIL",complete=failure==null,totalEvents=total,selectedEvents=selected,buffers,groups,playbackStatus=playback,closeTraceStatus=closed,seconds=watch.Elapsed.TotalSeconds,failure,headerBase64=headerBytes==null?null:Convert.ToBase64String(headerBytes),timestampMode=rawClock?"RAW_ORIGINAL_CLOCK":"CONVERTED_FILETIME",qualification="NOT_RUN",scope="Retained native GPU event bytes and clock only;no causal frame/mainpass qualification."});
        File.WriteAllText(resultPath,result,new UTF8Encoding(false));
        return result;
    }
}
