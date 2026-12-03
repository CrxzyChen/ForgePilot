"""Read-only policy and ideal-processor metadata; never actual core residency."""
import ctypes as c
from ctypes import wintypes as w
import json
import math
import os
import pathlib
import struct
import sys
import time
import psutil

k=c.WinDLL('kernel32',use_last_error=True)
def api(name,args,result=w.BOOL):
    f=getattr(k,name);f.argtypes=args;f.restype=result;return f
open_process=api('OpenProcess',[w.DWORD,w.BOOL,w.DWORD],w.HANDLE)
open_thread=api('OpenThread',[w.DWORD,w.BOOL,w.DWORD],w.HANDLE)
close=api('CloseHandle',[w.HANDLE])
process_info=api('GetProcessInformation',[w.HANDLE,c.c_int,c.c_void_p,w.DWORD])
cpu_sets=api('GetSystemCpuSetInformation',[c.c_void_p,w.ULONG,c.POINTER(w.ULONG),w.HANDLE,w.ULONG])
thread_pid=api('GetProcessIdOfThread',[w.HANDLE],w.DWORD)
process_times=api('GetProcessTimes',[w.HANDLE,*([c.POINTER(c.c_uint64)]*4)])
thread_times=api('GetThreadTimes',[w.HANDLE,*([c.POINTER(c.c_uint64)]*4)])
class Processor(c.Structure):_fields_=[('group',w.WORD),('number',w.BYTE),('reserved',w.BYTE)]
class Power(c.Structure):_fields_=[('version',w.ULONG),('control',w.ULONG),('state',w.ULONG)]
ideal=api('GetThreadIdealProcessorEx',[w.HANDLE,c.POINTER(Processor)])
def checked(ok):
    if not ok:raise c.WinError(c.get_last_error())
def times(fn,handle):
    values=[c.c_uint64() for _ in range(4)];checked(fn(handle,*map(c.byref,values)))
    return dict(createdFileTime=str(values[0].value),kernel100ns=str(values[2].value),user100ns=str(values[3].value))
def topology(handle):
    size=w.ULONG();ok=cpu_sets(None,0,c.byref(size),handle,0)
    assert ok or c.get_last_error()==122
    assert 0<size.value<=1024*1024
    buffer=c.create_string_buffer(size.value);checked(cpu_sets(buffer,len(buffer),c.byref(size),handle,0))
    rows=[];offset=0
    while offset<size.value:
        length,kind=struct.unpack_from('<II',buffer,offset);assert 8<=length<=size.value-offset
        if kind==0:
            assert length>=32
            ident,group,logical,core,cache,numa,efficiency,flags=struct.unpack_from('<IHBBBBBB',buffer,offset+8)
            rows.append(dict(id=ident,group=group,logicalProcessor=logical,core=core,lastLevelCache=cache,numa=numa,efficiencyClass=efficiency,flags=flags))
        else:rows.append(dict(type=kind,status='UNSUPPORTED_RECORD',size=length))
        offset+=length
    assert offset==size.value
    return rows
def read(identities):
    assert isinstance(identities,list) and 1<=len(identities)<=4
    assert len({r['pid'] for r in identities})==len(identities)
    for r in identities:
        assert type(r['pid']) is int and 0<r['pid']<=0xffffffff
        assert type(r['birth']) in [int,float] and math.isfinite(r['birth']) and r['birth']>0
    result=dict(version='owned-native-scheduling-state/1',status='MEASURED',startNs=str(time.perf_counter_ns()),processes=[])
    for identity in identities:
        pid,birth=identity['pid'],identity['birth'];process=psutil.Process(pid)
        assert process.create_time()==birth,'PROCESS_BIRTH_CHANGED'
        handle=open_process(0x1000,False,pid);checked(handle)
        try:
            counters=times(process_times,handle)
            assert abs((int(counters['createdFileTime'])-116444736000000000)/1e7-birth)<1e-6,'HANDLE_BIRTH_CHANGED'
            power=Power(1,0,0)
            policy=(dict(status='MEASURED',version=power.version,controlMask=power.control,stateMask=power.state)
                    if process_info(handle,4,c.byref(power),c.sizeof(power)) else dict(status='NOT_RUN',error=c.get_last_error()))
            # Read values after the API call, not before it.
            if policy['status']=='MEASURED':policy.update(version=power.version,controlMask=power.control,stateMask=power.state)
            row=dict(identity=identity,processTimes=counters,priorityClass=int(process.nice()),affinity=process.cpu_affinity(),power=policy,cpuSets=topology(handle),threads=[])
            threads=process.threads();assert len(threads)<=64
            for thread in threads:
                th=open_thread(0x0800,False,thread.id)
                if not th:row['threads'].append(dict(tid=thread.id,status='NOT_RUN',error=c.get_last_error()));continue
                try:
                    assert thread_pid(th)==pid,'THREAD_OWNER_CHANGED'
                    timing=times(thread_times,th);processor=Processor()
                    preferred=(dict(status='MEASURED',group=processor.group,number=processor.number)
                               if ideal(th,c.byref(processor)) else dict(status='NOT_RUN',error=c.get_last_error()))
                    if preferred['status']=='MEASURED':preferred.update(group=processor.group,number=processor.number)
                    row['threads'].append(dict(tid=thread.id,status='MEASURED',**timing,idealProcessor=preferred))
                finally:checked(close(th))
            assert psutil.Process(pid).create_time()==birth,'PROCESS_BIRTH_CHANGED_AFTER_READ'
            result['processes'].append(row)
        finally:checked(close(handle))
    result['endNs']=str(time.perf_counter_ns());return result
if __name__=='__main__':
    if sys.argv[1]=='--self-test':
        identity=dict(pid=os.getpid(),birth=psutil.Process().create_time());result=read([identity]);rejected=[]
        for name,invalid in [('foreign-birth',[identity|dict(birth=identity['birth']+1)]),('invalid-pid',[identity|dict(pid=-1)]),('duplicate',[identity,identity]),('empty',[])]:
            try:read(invalid)
            except AssertionError:rejected.append(name)
            else:raise AssertionError('negative accepted:'+name)
        result['negativeControls']=rejected
    else:
        request=json.loads(pathlib.Path(sys.argv[1]).read_text(encoding='utf8'));assert request['version']=='owned-native-scheduling-request/1'
        result=read(request['processes'])
    print(json.dumps(result,ensure_ascii=True))
