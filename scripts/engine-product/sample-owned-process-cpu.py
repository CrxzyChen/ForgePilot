"""Bounded read-only CPU accounting for explicitly pinned test process identities."""
import json
import pathlib
import sys
import time
import psutil

request_path,folder=map(pathlib.Path,sys.argv[1:])
request=json.loads(request_path.read_text(encoding='utf8'))
assert request['version']=='n08-owned-process-cpu-request/1'
targets=request['processes'];assert 1<=len(targets)<=32
assert len({r['pid'] for r in targets})==len(targets)
processes=[];headers=[];rows=[];errors=[]
try:
    for row in targets:
        assert isinstance(row['pid'],int) and row['pid']>0 and isinstance(row['birth'],(int,float))
        p=psutil.Process(row['pid']);assert p.create_time()==row['birth'],'PID_BIRTH_MISMATCH'
        headers.append(dict(pid=p.pid,birth=p.create_time(),name=p.name(),priority=int(p.nice()),affinity=p.cpu_affinity()))
        processes.append(p)
    started=time.perf_counter_ns()
    ready=folder/'cpu-ready.tmp'
    ready.write_text(json.dumps(dict(version='n08-owned-process-cpu-ready/1',pid=psutil.Process().pid,startedNs=str(started),processes=headers)),encoding='utf8')
    ready.replace(folder/'cpu-ready.json')
    while len(rows)<4000 and time.perf_counter_ns()-started<45_000_000_000:
        begin=time.perf_counter_ns();values=[]
        for p,h in zip(processes,headers):
            assert p.create_time()==h['birth'],'PID_BIRTH_MISMATCH'
            cpu=p.cpu_times();values.append([p.pid,cpu.user,cpu.system])
        rows.append(dict(ordinal=len(rows),startNs=str(begin),endNs=str(time.perf_counter_ns()),values=values))
        if (folder/'cpu-stop.json').exists():break
        time.sleep(.01)
    stopped=(folder/'cpu-stop.json').exists()
    assert stopped,'CPU_SAMPLER_BUDGET_EXCEEDED'
except Exception as error:
    errors.append(dict(type=type(error).__name__,message=str(error)))
finally:
    result=dict(version='n08-owned-process-cpu/1',status='COMPLETE' if not errors else 'FAILED',clock='PYTHON_PERF_COUNTER_NS',cpuSource='PSUTIL_PROCESS_USER_SYSTEM_SECONDS',requestedIntervalMs=10,maxSamples=4000,maxDurationMs=45000,headers=headers,rows=rows,errors=errors)
    with (folder/'process-cpu.json').open('x',encoding='utf8') as f:json.dump(result,f)
if errors:raise SystemExit(1)
