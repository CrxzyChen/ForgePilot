"""One owned ordinary MCP workload with/without periodic native RSS sampling."""
import ctypes
from ctypes import wintypes as w
import hashlib
import importlib.util
import json
import math
import os
from pathlib import Path
import shutil
import subprocess
import sys
import threading
import time
import traceback

ROOT=Path(__file__).resolve().parents[2]
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8'))
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
profile=read(ROOT/'docs/testing/R17-RSS-OBSERVER-COST-v1.json')
job_path=Path(sys.argv[1]).resolve();job=read(job_path);out=Path(job['directory'])
spec=importlib.util.spec_from_file_location('rss_cost_reader',ROOT/profile['reader'])
native=importlib.util.module_from_spec(spec);spec.loader.exec_module(native)
def put(name,value):
    path=out/name;path.write_text(json.dumps(value,ensure_ascii=False,indent=2)+'\n',encoding='utf-8');return path
events=out/'process-events.jsonl';events.write_text('',encoding='utf-8')
config=put('wrapper-config.json',dict(actor=str(ROOT/profile['actor']),actorArgs=['--child',str(job_path)],events=str(events)))
child=subprocess.Popen([shutil.which('node'),str(ROOT/profile['wrapper']),str(config)],cwd=ROOT,stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True,encoding='utf-8',creationflags=subprocess.CREATE_NO_WINDOW)
ready,done=threading.Event(),threading.Event();messages=[]
def consume(stream,name):
    with (out/name).open('w',encoding='utf-8') as f:
        for line in stream:
            f.write(line);f.flush()
            try:
                value=json.loads(line)
                if value.get('phase') in ['observer-actor-ready','observer-actor-done']:
                    messages.append(value)
                    (ready if value['phase']=='observer-actor-ready' else done).set()
            except (ValueError,AttributeError):pass
threads=[threading.Thread(target=consume,args=(child.stdout,'wrapper-stdout.txt'),daemon=True),threading.Thread(target=consume,args=(child.stderr,'wrapper-stderr.txt'),daemon=True)]
for thread in threads:thread.start()
result=dict(identity='r17-rss-observer-cell/1',label=job['label'],rssMode=job['rssMode'],entry=job['entry'],preset=job['preset'],repetition=job['repetition'],status='FAIL',qualification='NOT_RUN',formalAdmission=False)
rows=[];known_product=set();roots={};controls={};owners={};skips=[]
cpu_start=time.process_time_ns();elapsed_start=time.perf_counter_ns()
stream=(out/'memory.jsonl').open('w',encoding='utf-8')
def take(phase,slot,due):
    began=time.perf_counter_ns();sample=reader.read();ended=time.perf_counter_ns()
    row=dict(phase=phase,slot=slot,dueNs=due,startedNs=began,endedNs=ended,sample=sample)
    stream.write(json.dumps(row)+'\n');stream.flush();rows.append(row)
    if sample['status']!='MEASURED':return row
    live={f"{p['pid']}:{p['birthFileTime100ns']}":p for p in sample['observation']['processes']}
    launches=[e for e in map(json.loads,events.read_text(encoding='utf-8').splitlines()) if e['kind']=='mcp-spawn']
    for e in launches:
        for key,p in live.items():
            birth_ms=(int(p['birthFileTime100ns'])-116444736000000000)/10000
            if p['pid']==e['pid'] and e['beforeUnixMs']-1<=birth_ms<=e['afterUnixMs']+1:
                roots[key]=dict(**e,birth=p['birthFileTime100ns']);known_product.add(key)
    for key,p in live.items():
        if key in roots and job['entry']=='source-mcp':
            assert p['name'].lower()=='node.exe';controls[key]=dict(pid=p['pid'],birth=p['birthFileTime100ns'],name=p['name'])
        if job['entry']=='packaged-mcp' and p['name'].lower()=='electron.exe' and any(p['parent']==r['pid'] and int(p['birthFileTime100ns'])>=int(r['birth']) for r in roots.values()):
            controls[key]=dict(pid=p['pid'],birth=p['birthFileTime100ns'],name=p['name'])
    for _ in range(128):
        added={k for k,p in live.items() if k not in known_product and any(pk in known_product and pp['pid']==p['parent'] and int(pp['birthFileTime100ns'])<=int(p['birthFileTime100ns']) for pk,pp in live.items())}
        if not added:break
        known_product.update(added)
    product={k:p for k,p in live.items() if k in known_product}
    row['product']=dict(keys=list(product),rssBytes=sum(p['rssBytes'] for p in product.values()),privateBytes=sum(p['privateBytes'] for p in product.values()))
    for key,p in product.items():
        owner=owners.setdefault(key,dict(pid=p['pid'],birth=p['birthFileTime100ns'],parent=p['parent'],name=p['name'],rssPeak=0,privatePeak=0,lifetimePeak=0,firstPhase=phase,lastPhase=phase))
        owner['rssPeak']=max(owner['rssPeak'],p['rssBytes']);owner['privatePeak']=max(owner['privatePeak'],p['privateBytes']);owner['lastPhase']=phase
        if p['lifetimeRssPeakStatus']!='AVAILABLE':owner['lifetimePeak']=None
        elif owner['lifetimePeak'] is not None:owner['lifetimePeak']=max(owner['lifetimePeak'],p['peakRssBytes'])
    return row
try:
    assert ready.wait(15),'Wrapper readiness timeout'
    kernel=ctypes.WinDLL('kernel32',use_last_error=True)
    kernel.GetProcessTimes.argtypes=[w.HANDLE,*([ctypes.POINTER(w.FILETIME)]*4)]
    times=[w.FILETIME() for _ in range(4)]
    assert kernel.GetProcessTimes(child._handle,*[ctypes.byref(t) for t in times])
    birth=str(times[0].dwHighDateTime<<32|times[0].dwLowDateTime)
    reader=native.NativeSnapshotReader(child.pid,birth)
    result['owner']=dict(pid=child.pid,birth=birth,pythonObserverPid=os.getpid())
    now=time.perf_counter_ns();assert take('baseline',0,now)['sample']['status']=='MEASURED'
    start=time.perf_counter_ns();interval=profile['limits']['intervalMs']*1_000_000;slot=0
    child.stdin.write('{"command":"run"}\n');child.stdin.flush()
    while not done.is_set():
        assert child.poll() is None,'Wrapper exited before done/stop handshake'
        assert time.perf_counter_ns()-start<profile['limits']['maximumSecondsPerCell']*1_000_000_000,'Actor maximum duration'
        if job['rssMode']=='off':done.wait(interval/1e9);continue
        due=start+slot*interval
        remaining=(due-time.perf_counter_ns())/1e9
        if remaining>0 and done.wait(remaining):break
        take('workload',slot,due);slot+=1
        next_slot=math.floor((time.perf_counter_ns()-start)/interval)
        if next_slot>slot:skips.append(dict(firstSlot=slot,count=next_slot-slot));slot=next_slot
    result['workloadEndedNs']=time.perf_counter_ns();result['workloadStartedNs']=start
    completed=[m for m in messages if m['phase']=='observer-actor-done'];assert len(completed)==1 and completed[0]['exitCode']==0,completed
    retire_start=time.perf_counter_ns();retire_slot=0
    while True:
        due=retire_start+retire_slot*interval
        if due>time.perf_counter_ns():time.sleep((due-time.perf_counter_ns())/1e9)
        row=take('retirement',retire_slot,due)
        if row['sample']['status']=='MEASURED' and not row.get('product',{}).get('keys'):
            result['retirement']=dict(status='OBSERVED_OWNERS_RETIRED' if job['rssMode']=='on' else 'OFF_NO_WORKLOAD_MEMORY_COVERAGE',elapsedMs=(time.perf_counter_ns()-retire_start)/1e6);break
        assert time.perf_counter_ns()-retire_start<=profile['limits']['retirementDeadlineMs']*1_000_000,'Observed product retirement deadline'
        retire_slot+=1
    child.stdin.write('{"command":"stop"}\n');child.stdin.flush();assert child.wait(timeout=15)==0
    for thread in threads:thread.join(5)
    launches=[e for e in map(json.loads,events.read_text(encoding='utf-8').splitlines()) if e['kind']=='mcp-spawn']
    closes=[e for e in map(json.loads,events.read_text(encoding='utf-8').splitlines()) if e['kind']=='mcp-close']
    assert len(launches)==len(closes)==1 and closes[0]['code']==0 and closes[0]['signal'] is None
    actor=read(job['observation']);assert actor['status']=='PASS' and len(actor['trace'])==325
    workload=[r for r in rows if r['phase']=='workload']
    assert bool(workload)==(job['rssMode']=='on')
    if job['rssMode']=='on':assert len(roots)==len(controls)==1,(roots,controls)
    result.update(status='RECORDED',messages=messages,roots=roots,controls={k:{**v,**owners[k]} for k,v in controls.items()},owners=owners,observedProductKeys=sorted(known_product),
        coverage=dict(workloadSamples=len(workload),unavailable=[r['slot'] for r in workload if r['sample']['status']!='MEASURED'],late=[r['slot'] for r in workload if r['startedNs']-r['dueNs']>interval],overlong=[r['slot'] for r in workload if r['endedNs']-r['startedNs']>interval],skips=skips),
        actorObservation=dict(path=job['observation'],sha256=sha(job['observation'])))
    result['controlPeakScope']=dict(limitBytes=profile['limits']['controlProcessPeakRssBytes'],status='NOT_RUN' if job['rssMode']=='off' else 'RECORDED',sampledWithinLimit=None if job['rssMode']=='off' else all(v['rssPeak']<=profile['limits']['controlProcessPeakRssBytes'] for v in result['controls'].values()))
except Exception:result['error']=traceback.format_exc()
finally:
    if child.poll() is None:
        if done.is_set():
            try:child.stdin.write('{"command":"stop"}\n');child.stdin.flush();child.wait(timeout=15)
            except Exception:pass
        if child.poll() is None:
            subprocess.run([str(Path(os.environ['SystemRoot'])/'System32/taskkill.exe'),'/PID',str(child.pid),'/T','/F'],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,creationflags=subprocess.CREATE_NO_WINDOW)
            child.wait(timeout=15)
    for thread in threads:thread.join(5)
    stream.close()
    result.update(observerCpuMs=(time.process_time_ns()-cpu_start)/1e6,elapsedMs=(time.perf_counter_ns()-elapsed_start)/1e6,wrapperExitCode=child.returncode)
    put('derived-memory.json',rows)
    result['artifacts']={str(p):sha(p) for p in out.iterdir() if p.is_file()}
    put('memory-result.json',result)
print(json.dumps(dict(status=result['status'],label=job['label'],result=str(out/'memory-result.json'))),flush=True)
sys.exit(0 if result['status']=='RECORDED' else 1)
