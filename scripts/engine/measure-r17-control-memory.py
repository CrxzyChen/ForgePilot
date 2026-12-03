"""Actual owned MCP trees at fixed cadence; no product or old actor rewrites."""
import argparse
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
import tempfile
import threading
import time
import traceback

ROOT = Path(__file__).resolve().parents[2]
PROFILE = ROOT / 'docs/testing/R17-CONTROL-MEMORY-BASELINE-v1.json'
READER = ROOT / 'scripts/engine/owned-process-native-snapshot-v2.py'
ACTOR = ROOT / 'scripts/engine/measure-r17-control-phases-v2.mjs'
WRAPPER = ROOT / 'scripts/engine/r17-control-memory-actor.mjs'
profile = json.loads(PROFILE.read_text(encoding='utf8'))
spec = importlib.util.spec_from_file_location('r17_memory_reader', READER)
native = importlib.util.module_from_spec(spec);spec.loader.exec_module(native)
parser = argparse.ArgumentParser();parser.add_argument('mode', choices=['source', 'bundled']);parser.add_argument('--receipt');parser.add_argument('--memory-v3',action='store_true');args = parser.parse_args()
assert args.mode == 'source' or args.receipt
def sha(p): return hashlib.sha256(Path(p).read_bytes()).hexdigest()
def read(p): return json.loads(Path(p).read_text(encoding='utf8'))
base = ROOT / 'artifacts/engine-functional/r17-control-memory';base.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='run-', dir=base))
def put(name, value):
    p = out / name;p.write_text(json.dumps(value, ensure_ascii=False, indent=2)+'\n', encoding='utf8');return p
inputs = [Path(__file__).resolve(), PROFILE, READER, READER.with_name('owned-process-native-snapshot.py'), ACTOR, WRAPPER,
          ROOT / profile['policy'], ROOT / profile['actorProfile'], Path(sys.executable), Path(shutil.which('node'))]
if args.memory_v3:
    inputs += [ROOT/'docs/testing/R17-MEMORY-v3-WINDOW.json',ROOT/'docs/design/ENGINE-MEMORY-ACCEPTANCE-v3.json',
               ROOT/'scripts/engine/r17-memory-window-events.mjs']
hashes = {str(p): sha(p) for p in inputs}
put('preactor.json', dict(identity=profile['identity'], mode=args.mode, actorStarted=False, hashes=hashes))
events = out / 'process-events.jsonl';events.write_text('', encoding='utf8')
config = put('actor-config.json', dict(actor=str(ACTOR), mode=args.mode, receipt=args.receipt, events=str(events)))
memory_preparation = None
if args.memory_v3:
    from memory_acceptance_policy import load_active_policy, reference
    active_memory = load_active_policy()
    memory_preparation = put('memory-window-preparation.json',dict(identity='r17-memory-v3-preparation/1',
        preparedAtUnixNs=time.time_ns(),memoryAcceptancePolicy=active_memory['reference'],
        windowMethod=reference(ROOT/'docs/testing/R17-MEMORY-v3-WINDOW.json'),
        sourceHashes=hashes,mode=args.mode,qualification='NOT_RUN',formalAdmission=False))
gate_dir = ROOT / 'artifacts/engine-functional/R17/P88-01-control-phase-baseline-v2'
before_gates = set(gate_dir.iterdir())
child = subprocess.Popen([shutil.which('node'), str(WRAPPER), str(config)], cwd=ROOT, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                         text=True, encoding='utf8', creationflags=subprocess.CREATE_NO_WINDOW,
                         env={**os.environ,'AIGAME_R17_MEMORY_WINDOW_EVENTS':str(out/'memory-window-events.jsonl') if args.memory_v3 else ''})
ready, done = threading.Event(), threading.Event();messages=[]
def consume(stream, filename):
    with (out/filename).open('w', encoding='utf8') as f:
        for line in stream:
            f.write(line);f.flush()
            try:
                value=json.loads(line)
                if value.get('phase')=='observer-actor-ready': ready.set()
                if value.get('phase')=='observer-actor-done': messages.append(value);done.set()
                if value.get('status')=='FORWARD_COMPLETE': print(line.strip(), flush=True)
            except (ValueError, AttributeError): pass
threads=[threading.Thread(target=consume,args=(child.stdout,'actor-stdout.txt'),daemon=True),threading.Thread(target=consume,args=(child.stderr,'actor-stderr.txt'),daemon=True)]
for thread in threads: thread.start()
result=dict(identity=profile['identity'],mode=args.mode,status='FAIL',hashes=hashes,qualification='NOT_RUN',formalAdmission=False)
if memory_preparation:
    result['memoryWindowPreparation']=dict(path=str(memory_preparation),sha256=sha(memory_preparation))
rows=[];owners={};roots={};role_keys=set();skips=[];retirement_start=None
start=time.perf_counter_ns();cpu_start=time.process_time_ns();interval=profile['limits']['intervalMs']*1_000_000
try:
    assert ready.wait(15), 'Owned actor did not become ready'
    kernel=ctypes.WinDLL('kernel32',use_last_error=True)
    kernel.GetProcessTimes.argtypes=[w.HANDLE,*([ctypes.POINTER(w.FILETIME)]*4)]
    times=[w.FILETIME() for _ in range(4)]
    assert kernel.GetProcessTimes(child._handle,*[ctypes.byref(t) for t in times])
    birth=str(times[0].dwHighDateTime<<32|times[0].dwLowDateTime)
    reader=native.NativeSnapshotReader(child.pid,birth)
    put('owner.json',dict(pid=child.pid,birth=birth,pythonObserverPid=__import__('os').getpid()))
    slot=0;start=time.perf_counter_ns();started=False
    with (out/'samples.jsonl').open('w',encoding='utf8') as stream:
        while time.perf_counter_ns()-start < profile['limits']['maximumSeconds']*1_000_000_000:
            due=start+slot*interval;now=time.perf_counter_ns()
            if now<due: time.sleep((due-now)/1e9)
            began=time.perf_counter_ns();sample=reader.read();ended=time.perf_counter_ns()
            row=dict(slot=slot,dueNs=due,startedNs=began,endedNs=ended,sample=sample)
            rows.append(row);stream.write(json.dumps(row)+'\n');stream.flush()
            assert child.poll() is None,'Actor exited before explicit stop'
            if not started:
                assert sample['status']=='MEASURED','Initial ownership observation failed'
                child.stdin.write('{"command":"run"}\n');child.stdin.flush();started=True
            if sample['status']=='MEASURED':
                obs=sample['observation'];live={}
                for p in obs['processes']:
                    key=f"{p['pid']}:{p['birthFileTime100ns']}";live[key]=p
                    owner=owners.setdefault(key,dict(pid=p['pid'],birth=p['birthFileTime100ns'],parent=p['parent'],name=p['name'],firstSlot=slot,lastSlot=slot,rssPeak=0,privatePeak=0,lifetimePeak=0))
                    owner['lastSlot']=slot;owner['rssPeak']=max(owner['rssPeak'],p['rssBytes']);owner['privatePeak']=max(owner['privatePeak'],p['privateBytes'])
                    if p['lifetimeRssPeakStatus']!='AVAILABLE': owner['lifetimePeak']=None
                    elif owner['lifetimePeak'] is not None: owner['lifetimePeak']=max(owner['lifetimePeak'],p['peakRssBytes'])
                launches=[e for e in map(json.loads,events.read_text(encoding='utf8').splitlines()) if e['kind']=='mcp-spawn']
                for e in launches:
                    for key,p in live.items():
                        unix_ms=(int(p['birthFileTime100ns'])-116444736000000000)/10000
                        if p['pid']==e['pid'] and e['beforeUnixMs']-1<=unix_ms<=e['afterUnixMs']+1:
                            roots[key]=dict(**e,birth=p['birthFileTime100ns']);role_keys.add(key)
                # Birth-validated native ancestry has already admitted only owned processes.
                for _ in range(128):
                    added={key for key,p in live.items() if key not in role_keys and any(parent in role_keys and pp['pid']==p['parent'] and int(pp['birthFileTime100ns'])<=int(p['birthFileTime100ns']) for parent,pp in live.items())}
                    if not added: break
                    role_keys |= added
                product=[p for key,p in live.items() if key in role_keys]
                row['productCurrent']=dict(processKeys=[k for k in live if k in role_keys],rssBytes=sum(p['rssBytes'] for p in product),privateBytes=sum(p['privateBytes'] for p in product))
                # Compact derived rows are stored separately; native rows above stay untouched.
                if done.is_set() and retirement_start is None: retirement_start=time.perf_counter_ns()
                if retirement_start is not None:
                    if len(roots)==3 and not product:
                        result['retirement']=dict(status='OBSERVED_OWNERS_RETIRED',elapsedMs=(time.perf_counter_ns()-retirement_start)/1e6,lastSlot=slot);break
                    assert time.perf_counter_ns()-retirement_start<=profile['limits']['productRetirementDeadlineMs']*1_000_000,'Observed product owners did not retire by deadline'
            slot+=1
            next_slot=math.floor((time.perf_counter_ns()-start)/interval)
            if next_slot>slot: skips.append(dict(firstSlot=slot,count=next_slot-slot));slot=next_slot
        else: raise AssertionError('Observer maximum duration reached')
    assert len(messages)==1 and messages[0]['exitCode']==0, messages
    child.stdin.write('{"command":"stop"}\n');child.stdin.flush();assert child.wait(timeout=15)==0
    for thread in threads: thread.join(5)
    gate_paths=set(gate_dir.iterdir())-before_gates;assert len(gate_paths)==1
    receipt=next(iter(gate_paths))/'result.json';gate=read(receipt)
    assert gate['status']=='PASS' and len(gate['cases'])==4 and gate['failures']==gate['skips']==gate['changedInputs']==[]
    unavailable=[r['slot'] for r in rows if r['sample']['status']!='MEASURED']
    late=[r['slot'] for r in rows if r['startedNs']-r['dueNs']>interval]
    long=[r['slot'] for r in rows if r['endedNs']-r['startedNs']>interval]
    controls=[dict(**owners[key],launch=roots[key]) for key in roots]
    assert len(controls)==3 and all(c['rssPeak']>0 for c in controls)
    products=[dict(slot=r['slot'],**r['productCurrent']) for r in rows if 'productCurrent' in r]
    put('product-timeline.json',products)
    result.update(status='RECORDED',actorReceipt=dict(path=str(receipt),sha256=sha(receipt)),coverage=dict(status='COMPLETE_SAMPLED_WINDOW' if not(unavailable or late or long or skips) else 'INCOMPLETE',samples=len(rows),unavailable=unavailable,late=late,overlong=long,skips=skips),
                  controls=controls,owners=list(owners.values()),observedProductOwnerKeys=sorted(role_keys),
                  sampledProductTreePeak=max(products,key=lambda p:p['rssBytes']),sampledOwnedActorTreePeak=max((r['sample']['observation']['rssBytes'] for r in rows if r['sample']['status']=='MEASURED'),default=None),
                  controlPeakScope=dict(limitBytes=1073741824,sampledWithinLimit=all(c['rssPeak']<=1073741824 for c in controls),lifetimeAvailable=all(c['lifetimePeak'] is not None for c in controls),lifetimeWithinLimit=all(c['lifetimePeak'] is not None and c['lifetimePeak']<=1073741824 for c in controls)),
                  retentionQualification='NOT_RUN',overheadQualification='NOT_RUN',internalPhasePartition='NOT_RUN')
except Exception:
    result['error']=traceback.format_exc()
finally:
    if child.poll() is None:
        try:
            if done.is_set(): child.stdin.write('{"command":"stop"}\n');child.stdin.flush();child.wait(timeout=15)
            else: child.terminate();child.wait(timeout=15)
        except Exception: child.kill();child.wait(timeout=15)
    for thread in threads: thread.join(5)
    result.update(observerCpuMs=(time.process_time_ns()-cpu_start)/1e6,elapsedMs=(time.perf_counter_ns()-start)/1e6,changedInputs=[p for p,h in hashes.items() if sha(p)!=h])
    result['artifactHashes']={str(p):sha(p) for p in out.iterdir() if p.is_file()}
    put('result.json',result)
print(json.dumps(dict(path=str(out/'result.json'),status=result['status'],coverage=result.get('coverage'),retirement=result.get('retirement')),ensure_ascii=False))
sys.exit(0 if result['status']=='RECORDED' and not result['changedInputs'] else 1)
