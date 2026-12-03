"""Bounded causal trace-output experiment, never ordinary performance acceptance."""
import hashlib
import json
import os
from pathlib import Path
import runpy
import subprocess
import sys
import tempfile
import threading
import time
import psutil

root=Path(__file__).resolve().parents[2]
base=Path(sys.argv[1]).resolve()
mode=sys.argv[2]
asynchronous=len(sys.argv)>3 and sys.argv[3]=='async'
assert mode in ['file','slow-pipe']
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
binding=read(base/'build-binding.json');fixture=read(base/'baseline.json')['package']
out=Path(tempfile.mkdtemp(prefix='trace-output-diagnostic-',dir=root/'artifacts/engine-product/N08'))
command=[binding['executable'],'--package',fixture['path'],'--native-window-input-trace','--profile-frames','4200' if mode=='file' else '600']
report=dict(identity='trace-output-diagnostic/1',mode=mode,asynchronous=asynchronous,command=command,status='RUNNING',qualification='NOT_RUN_DIAGNOSTIC',sourceBinding=str(base/'build-binding.json'))
def save(): (out/'result.json').write_text(json.dumps(report,indent=2),encoding='utf8')
hashes={**binding['sourceHashes'],binding['executable']:binding['executableSha256'],fixture['path']:fixture['sha256'],str(Path(__file__).resolve()):sha(__file__)}
for p,h in hashes.items():assert sha(p)==h,p
report['hashes']=hashes;save();print(json.dumps(dict(out=str(out),status='DIAGNOSING',mode=mode)),flush=True)
child=None;thread=None;chunks=[];errors=[];injected=threading.Event();buffered=0
def drain():
    global buffered
    try:
        while line:=child.stderr.readline():
            buffered+=len(line);assert buffered<=64*1024*1024,'DIAGNOSTIC_CAPTURE_LIMIT'
            chunks.append(line)
            if line.startswith(b'{'):
                row=json.loads(line)
                if not injected.is_set() and row.get('stage')=='present-submitted' and row['tick']>=240:
                    report['injection']=dict(stage=row['stage'],tick=row['tick'],atMicros=row['atMicros'],holdMs=250,scope='Diagnostic pipe reader only; not engine or authority clock')
                    injected.set();time.sleep(.250)
    except BaseException as error:errors.append(repr(error));injected.set()
try:
    with (out/'stdout.txt').open('xb') as stdout, (out/'stderr.txt').open('xb') as stderr:
        child=subprocess.Popen(command,cwd=root,stdout=stdout,stderr=stderr if mode=='file' else subprocess.PIPE,creationflags=subprocess.CREATE_NO_WINDOW)
        birth=psutil.Process(child.pid).create_time();report['owner']=dict(pid=child.pid,birth=birth);save()
        if mode=='slow-pipe':
            thread=threading.Thread(target=drain);thread.start();assert injected.wait(40),'INJECTION_NOT_REACHED';assert not errors,errors
            time.sleep(1)
            helper=runpy.run_path(str(root/'scripts/engine-product/collect-player-commit-endpoint.py'))
            title=read(fixture['path'])['project']['name'];closed=False
            for name in [title,title+' — Simulation overloaded']:
                try:report['close']=helper['close_owned_window'](child.pid,birth,name);closed=True;break
                except AssertionError:pass
            assert closed,'OWNED_CLOSE_WINDOW_NOT_FOUND'
        report['exitCode']=child.wait(timeout=230)
        if thread:thread.join(timeout=10);assert not thread.is_alive() and not errors,errors;stderr.writelines(chunks)
    lines=(out/'stderr.txt').read_text(encoding='utf8').splitlines();rows=[json.loads(v) for v in lines if v.startswith('{')]
    costs=[v for v in rows if v.get('kind')=='native-window-trace-output/1'];assert len(costs)==1
    report['outputCosts']=costs[0]
    endings=[v for v in rows if v.get('stage')=='window-loop-ended'];assert len(endings)==1
    end=endings[0]['details'];cpu=end['completeFrameTimings'];report['window']=dict(tick=endings[0]['tick'],failure=end['failure'],completedFrames=cpu['completedPresentations'],largestCpuRows=sorted(cpu['rows'],key=lambda r:r['hostCompletePresentationMs'],reverse=True)[:5])
    closed=[v for v in rows if v.get('stage')=='window-closed'];report['closed']=closed
    report['processRetired']=not psutil.pid_exists(child.pid) or psutil.Process(child.pid).create_time()!=birth
    assert report['processRetired']
    if mode=='slow-pipe':
        assert report['injection'] and closed
        present=next(v for v in costs[0]['stages'] if v['stage']=='present-submitted')
        assert present['maxMs']>=100 and present['maxTick']>=report['injection']['tick']
        if asynchronous:
            assert costs[0]['deliveryStatus']=='COMPLETE' and costs[0]['droppedRecords']==costs[0]['retainedBytesAfterJoin']==0
            assert not any(v['details']['scheduleOverloaded'] for v in closed)
            assert not any(v.get('stage')=='trace-truncated' for v in rows)
            producer=next(v for v in costs[0]['producerStages'] if v['stage']=='present-submitted')
            assert producer['maxMs']<100 and report['window']['largestCpuRows'][0]['hostCompletePresentationMs']<100
            assert report['window']['tick']>report['injection']['tick']+40
            report['status']='CONTROLLED_SINK_STALL_ISOLATED_FROM_RUNTIME_NOT_QUALIFICATION'
        else:
            assert any(v['details']['scheduleOverloaded'] for v in closed)
            report['status']='CONTROLLED_SINK_STALL_REPRODUCED_NOT_HISTORICAL_ATTRIBUTION'
    else:report['status']='DIAGNOSTIC_CAPTURED' if report['exitCode']==0 else 'DIAGNOSTIC_RUNTIME_FAILURE_CAPTURED'
    for p,h in hashes.items():assert sha(p)==h,p
except Exception as error:report.update(status='DIAGNOSTIC_METHOD_FAILED',error=str(error))
finally:
    if child and child.poll() is None:child.kill();child.wait(timeout=10);report['forcedCleanup']=True
    if thread and thread.is_alive():thread.join(timeout=10)
    if mode=='slow-pipe':(out/'stderr.txt').write_bytes(b''.join(chunks))
    save();print(json.dumps({k:report.get(k) for k in ['status','mode','error','outputCosts','window','closed']}),flush=True)
if report['status']=='DIAGNOSTIC_METHOD_FAILED':sys.exit(1)
