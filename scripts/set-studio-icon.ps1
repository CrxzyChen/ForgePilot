param(
  [Parameter(Mandatory=$true)][string]$Executable,
  [Parameter(Mandatory=$true)][string]$Icon
)
$ErrorActionPreference = 'Stop'
$target = (Resolve-Path -LiteralPath $Executable).Path
$asset = (Resolve-Path -LiteralPath $Icon).Path
$artifactRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../artifacts')) + [IO.Path]::DirectorySeparatorChar
if (-not $target.StartsWith($artifactRoot, [StringComparison]::OrdinalIgnoreCase) -or [IO.Path]::GetExtension($target) -ne '.exe') {
  throw 'Only a workspace artifacts executable may receive Studio branding.'
}
Add-Type -TypeDefinition @"
using System;
using System.IO;
using System.Linq;
using System.Collections.Generic;
using System.ComponentModel;
using System.Runtime.InteropServices;
public static class StudioIconResources {
  delegate bool NameCallback(IntPtr module, IntPtr type, IntPtr name, IntPtr data);
  delegate bool LangCallback(IntPtr module, IntPtr type, IntPtr name, ushort lang, IntPtr data);
  [DllImport("kernel32", CharSet=CharSet.Unicode, SetLastError=true)] static extern IntPtr LoadLibraryEx(string path, IntPtr file, uint flags);
  [DllImport("kernel32")] static extern bool FreeLibrary(IntPtr module);
  [DllImport("kernel32", CharSet=CharSet.Unicode, SetLastError=true)] static extern bool EnumResourceNames(IntPtr module, IntPtr type, NameCallback callback, IntPtr data);
  [DllImport("kernel32", CharSet=CharSet.Unicode, SetLastError=true)] static extern bool EnumResourceLanguages(IntPtr module, IntPtr type, IntPtr name, LangCallback callback, IntPtr data);
  [DllImport("kernel32", CharSet=CharSet.Unicode, SetLastError=true)] static extern IntPtr BeginUpdateResource(string path, bool deleteExisting);
  [DllImport("kernel32", CharSet=CharSet.Unicode, SetLastError=true)] static extern bool UpdateResource(IntPtr update, IntPtr type, IntPtr name, ushort lang, byte[] data, uint size);
  [DllImport("kernel32", CharSet=CharSet.Unicode, SetLastError=true)] static extern bool EndUpdateResource(IntPtr update, bool discard);
  [DllImport("kernel32", CharSet=CharSet.Unicode, SetLastError=true)] static extern IntPtr FindResourceEx(IntPtr module, IntPtr type, IntPtr name, ushort lang);
  [DllImport("kernel32")] static extern IntPtr LoadResource(IntPtr module, IntPtr resource);
  [DllImport("kernel32")] static extern IntPtr LockResource(IntPtr resource);
  [DllImport("kernel32")] static extern uint SizeofResource(IntPtr module, IntPtr resource);
  static void Check(bool ok) { if (!ok) throw new Win32Exception(Marshal.GetLastWin32Error()); }
  static int NumericName(IntPtr name) { long id=name.ToInt64(); if(id<1 || id>65535) throw new InvalidDataException("Expected numeric Electron icon resource"); return (int)id; }
  static byte[] Read(IntPtr module, int type, int id, ushort lang) {
    var resource=FindResourceEx(module,(IntPtr)type,(IntPtr)id,lang); Check(resource!=IntPtr.Zero);
    var data=new byte[SizeofResource(module,resource)];
    Marshal.Copy(LockResource(LoadResource(module,resource)),data,0,data.Length); return data;
  }
  public static void Apply(string path,string icon) {
    byte[] ico=File.ReadAllBytes(icon);
    if(ico.Length<6 || BitConverter.ToUInt16(ico,0)!=0 || BitConverter.ToUInt16(ico,2)!=1) throw new InvalidDataException("Invalid ICO");
    int count=BitConverter.ToUInt16(ico,4);
    if(count<1 || count>32 || ico.Length<6+16*count) throw new InvalidDataException("Invalid ICO directory");
    var images=new List<byte[]>();
    for(int i=0;i<count;i++) {
      int at=6+16*i; int length=checked((int)BitConverter.ToUInt32(ico,at+8)); int offset=checked((int)BitConverter.ToUInt32(ico,at+12));
      if(length<1 || offset<6+16*count || offset>ico.Length-length) throw new InvalidDataException("Invalid ICO payload");
      var image=new byte[length]; Array.Copy(ico,offset,image,0,length); images.Add(image);
    }
    var groups=new List<Tuple<int,ushort>>(); int maxId=0;
    var module=LoadLibraryEx(path,IntPtr.Zero,2); Check(module!=IntPtr.Zero);
    try {
      Check(EnumResourceNames(module,(IntPtr)3,(m,t,n,d)=>{maxId=Math.Max(maxId,NumericName(n));return true;},IntPtr.Zero));
      Check(EnumResourceNames(module,(IntPtr)14,(m,t,n,d)=>{
        int id=NumericName(n);
        Check(EnumResourceLanguages(m,t,n,(lm,lt,ln,lang,ld)=>{groups.Add(Tuple.Create(id,lang));return true;},IntPtr.Zero));return true;
      },IntPtr.Zero));
    } finally { FreeLibrary(module); }
    if(groups.Count==0 || maxId+count>65535) throw new InvalidDataException("No replaceable icon groups");
    var group=new byte[6+14*count]; Array.Copy(ico,group,6);
    for(int i=0;i<count;i++) {Array.Copy(ico,6+16*i,group,6+14*i,12);Array.Copy(BitConverter.GetBytes((ushort)(maxId+1+i)),0,group,18+14*i,2);}
    var update=BeginUpdateResource(path,false); Check(update!=IntPtr.Zero);
    try {
      foreach(ushort lang in groups.Select(g=>g.Item2).Distinct())
        for(int i=0;i<count;i++) Check(UpdateResource(update,(IntPtr)3,(IntPtr)(maxId+1+i),lang,images[i],(uint)images[i].Length));
      foreach(var g in groups) Check(UpdateResource(update,(IntPtr)14,(IntPtr)g.Item1,g.Item2,group,(uint)group.Length));
      Check(EndUpdateResource(update,false)); update=IntPtr.Zero;
    } finally { if(update!=IntPtr.Zero) EndUpdateResource(update,true); }
    module=LoadLibraryEx(path,IntPtr.Zero,2); Check(module!=IntPtr.Zero);
    try {
      foreach(var g in groups) {
        if(!Read(module,14,g.Item1,g.Item2).SequenceEqual(group)) throw new InvalidDataException("Icon group mismatch");
        for(int i=0;i<count;i++) if(!Read(module,3,maxId+1+i,g.Item2).SequenceEqual(images[i])) throw new InvalidDataException("Icon image mismatch");
      }
    } finally {FreeLibrary(module);}
  }
}
"@
[StudioIconResources]::Apply($target, $asset)
[pscustomobject]@{ok=$true; kind='forgepilot/windows-icon'; executable=$target; icon=$asset} | ConvertTo-Json -Compress
