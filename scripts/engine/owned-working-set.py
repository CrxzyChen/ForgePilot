"""Read page/region metadata only for an identity-checked owned process tree."""
import contextlib
import ctypes
from ctypes import wintypes as w
import hashlib
import io
import json
import os
from pathlib import Path
import runpy
import sys
import time

root_pid=int(sys.argv[1]); expected_birth=sys.argv[2]; output=Path(sys.argv[3]).resolve()
output.mkdir(parents=True,exist_ok=True)
assert ctypes.sizeof(ctypes.c_void_p)==8
saved_args=sys.argv[:];captured=io.StringIO();exit_code=0
try:
    sys.argv=[str(Path(__file__).with_name('owned-process-tree.py')),str(root_pid),expected_birth]
    with contextlib.redirect_stdout(captured):
        try:runpy.run_path(sys.argv[0],run_name='__main__')
        except SystemExit as error:exit_code=error.code
finally:sys.argv=saved_args
tree=json.loads(captured.getvalue());(output/'tree.json').write_text(json.dumps(tree,indent=2)+'\n',encoding='utf8')
assert exit_code==0 and tree['status']=='MEASURED' and tree['rootBirth']==expected_birth
assert tree['excludedObserverPid']==os.getpid()
k=ctypes.WinDLL('kernel32',use_last_error=True);p=ctypes.WinDLL('psapi',use_last_error=True)
class Region(ctypes.Structure):
    _fields_=[('base',ctypes.c_void_p),('allocationBase',ctypes.c_void_p),('allocationProtect',w.DWORD),('partitionId',w.WORD),('size',ctypes.c_size_t),('state',w.DWORD),('protect',w.DWORD),('kind',w.DWORD)]
class Memory(ctypes.Structure):
    _fields_=[('size',w.DWORD),('faults',w.DWORD),('peak',ctypes.c_size_t),('rss',ctypes.c_size_t),('peakPaged',ctypes.c_size_t),('paged',ctypes.c_size_t),('peakNonpaged',ctypes.c_size_t),('nonpaged',ctypes.c_size_t),('pagefile',ctypes.c_size_t),('peakPagefile',ctypes.c_size_t),('private',ctypes.c_size_t)]
assert ctypes.sizeof(Region)==48 and Region.size.offset==24 and Region.kind.offset==40
k.OpenProcess.argtypes=[w.DWORD,w.BOOL,w.DWORD];k.OpenProcess.restype=w.HANDLE
k.CloseHandle.argtypes=[w.HANDLE];k.GetProcessId.argtypes=[w.HANDLE];k.GetProcessId.restype=w.DWORD
k.GetProcessTimes.argtypes=[w.HANDLE,*([ctypes.POINTER(w.FILETIME)]*4)]
k.VirtualQueryEx.argtypes=[w.HANDLE,ctypes.c_void_p,ctypes.POINTER(Region),ctypes.c_size_t];k.VirtualQueryEx.restype=ctypes.c_size_t
p.QueryWorkingSet.argtypes=[w.HANDLE,ctypes.c_void_p,w.DWORD];p.QueryWorkingSet.restype=w.BOOL
p.GetMappedFileNameW.argtypes=[w.HANDLE,ctypes.c_void_p,w.LPWSTR,w.DWORD];p.GetMappedFileNameW.restype=w.DWORD
p.GetProcessMemoryInfo.argtypes=[w.HANDLE,ctypes.POINTER(Memory),w.DWORD]
def birth(handle):
    created,exited,kernel,user=(w.FILETIME() for _ in range(4))
    assert k.GetProcessTimes(handle,ctypes.byref(created),ctypes.byref(exited),ctypes.byref(kernel),ctypes.byref(user))
    number=lambda x:x.dwHighDateTime<<32|x.dwLowDateTime
    assert number(exited)==0,'OWNER_EXITED'
    return str(number(created))
def memory(handle):
    m=Memory();m.size=ctypes.sizeof(m);assert p.GetProcessMemoryInfo(handle,ctypes.byref(m),m.size)
    return {'rssBytes':m.rss,'privateBytes':m.private,'atUnixNs':str(time.time_ns())}
rows=[];started=time.time_ns()
for owner in tree['processes']:
    assert owner['pid']!=os.getpid()
    handle=k.OpenProcess(0x0400|0x0010,False,owner['pid'])
    row={'pid':owner['pid'],'birth':owner['birthFileTime100ns'],'name':owner['name'],'beforeUnixNs':str(time.time_ns())}
    try:
        assert handle and k.GetProcessId(handle)==owner['pid'],f'OWNED_QUERY_ACCESS:{ctypes.get_last_error()}'
        assert birth(handle)==row['birth'],'OWNER_IDENTITY_CHANGED'
        row['before']=memory(handle);capacity=1024*1024;attempts=[]
        for _ in range(8):
            buffer=ctypes.create_string_buffer(capacity);before=time.time_ns()
            ok=p.QueryWorkingSet(handle,buffer,capacity);error=0 if ok else ctypes.get_last_error()
            count=ctypes.c_size_t.from_buffer(buffer).value
            attempts.append({'capacity':capacity,'count':count,'error':error,'beforeUnixNs':str(before),'afterUnixNs':str(time.time_ns())})
            if ok:break
            assert error==24,f'QUERY_WORKING_SET_UNAVAILABLE:{error}'
            capacity=max(capacity*2,(count+1024)*8);assert capacity<=64*1024*1024,'WORKING_SET_BUFFER_BOUND'
        else:raise AssertionError('WORKING_SET_UNSTABLE')
        assert (count+1)*8<=capacity
        flags=list((ctypes.c_uint64*count).from_buffer(buffer,8));pages=sorted((value&~0xfff,value) for value in flags)
        assert len({address for address,_ in pages})==count
        raw_path=output/f'{owner["pid"]}-pages.bin';raw=buffer.raw[8:8+count*8];raw_path.write_bytes(raw)
        row.update(queryAttempts=attempts,pageCount=count,residentBytes=count*4096,rawPages=str(raw_path),rawSha256=hashlib.sha256(raw).hexdigest())
        regions=[];current=None
        for address,value in pages:
            if current is None or address>=int(current['base'],16)+current['size']:
                region=Region();queried=time.time_ns();size=k.VirtualQueryEx(handle,ctypes.c_void_p(address),ctypes.byref(region),ctypes.sizeof(region))
                if size==0:
                    current={'base':hex(address),'size':4096,'kind':0,'state':0,'error':ctypes.get_last_error(),'queriedAtUnixNs':str(queried)}
                else:
                    assert size==48 and region.base<=address<region.base+region.size
                    current={'base':hex(region.base),'allocationBase':hex(region.allocationBase or 0),'size':region.size,'kind':region.kind,'state':region.state,'protect':region.protect,'allocationProtect':region.allocationProtect,'queriedAtUnixNs':str(queried)}
                    if region.kind in [0x40000,0x1000000]:
                        name=ctypes.create_unicode_buffer(32768);length=p.GetMappedFileNameW(handle,ctypes.c_void_p(address),name,len(name))
                        current['mappedFile']=name.value if length and length<len(name) else None
                        current['mappedFileError']=0 if length and length<len(name) else ctypes.get_last_error()
                current.update(pages=0,sharablePages=0,shareCounts=[0]*8,workingSetProtectionCounts=[0]*32)
                regions.append(current)
            assert int(current['base'],16)<=address<int(current['base'],16)+current['size']
            current['pages']+=1;current['sharablePages']+=(value>>8)&1
            current['shareCounts'][(value>>5)&7]+=1;current['workingSetProtectionCounts'][value&31]+=1
        assert sum(r['pages'] for r in regions)==count
        row.update(status='MEASURED',regions=regions,after=memory(handle))
        assert birth(handle)==row['birth'],'OWNER_IDENTITY_CHANGED'
    except Exception as error:row.update(status='NOT_RUN',error=str(error))
    finally:
        row['afterUnixNs']=str(time.time_ns())
        if handle:k.CloseHandle(handle)
    rows.append(row)
result={'version':'owned-working-set/1','status':'MEASURED' if all(r['status']=='MEASURED' for r in rows) else 'NOT_RUN','rootPid':root_pid,'rootBirth':expected_birth,'excludedObserverPid':os.getpid(),'beforeUnixNs':str(started),'afterUnixNs':str(time.time_ns()),'pageBytes':4096,'processes':rows,'qualification':'NOT_RUN','limits':'Sequential live metadata queries, not atomic. Sharable is not unique physical sharing. Unavailable/free regions remain explicit; no contents read or working-set mutation.'}
(output/'result.json').write_text(json.dumps(result,indent=2)+'\n',encoding='utf8')
print(json.dumps({'status':result['status'],'result':str(output/'result.json'),'processes':len(rows),'elapsedMs':(int(result['afterUnixNs'])-started)/1e6}))
sys.exit(0 if result['status']=='MEASURED' else 1)
