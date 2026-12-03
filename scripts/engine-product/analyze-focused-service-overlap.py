"""Observed cross-thread overlap, never infer per-request or hardware-GPU causality."""
import collections
import copy
import hashlib
import importlib.util
import json
import math
import pathlib
import sys

base_path = pathlib.Path('scripts/engine-product/analyze-browser-task-trace.py').resolve()
spec = importlib.util.spec_from_file_location('intervals', base_path)
base = importlib.util.module_from_spec(spec)
spec.loader.exec_module(base)
read, union, clipped, length = base.read, base.union, base.clipped, base.length


def analyze(trace, browser, native):
    events = trace['traceEvents']
    owner = browser['renderer']
    threads = [e for e in events if e.get('name') == 'thread_name']
    gpu = [e for e in threads if e['args'].get('name') == 'CrGpuMain']
    assert len(gpu) == 1 and gpu[0]['pid'] != owner['pid'], 'GPU_THREAD_IDENTITY'
    gpu = dict(pid=gpu[0]['pid'], tid=gpu[0]['tid'])
    io = {}
    for name, pid in [('gpuIO', gpu['pid']), ('rendererIO', owner['pid'])]:
        rows = [e for e in threads if e['pid'] == pid and e['args'].get('name') == 'Chrome_ChildIOThread']
        assert len(rows) == 1
        io[name] = dict(pid=pid, tid=rows[0]['tid'])
    tasks = [e for e in events if e.get('pid') == gpu['pid'] and e.get('tid') == gpu['tid'] and e['ph'] == 'X']
    tasks = [e for e in tasks if e['name'] == 'ThreadControllerImpl::RunTask'];assert tasks
    assert all(all(isinstance(e.get(k), (int, float)) and math.isfinite(e[k]) and e[k] >= 0 for k in ('ts', 'dur', 'tdur')) for e in tasks)
    assert all(e['args'].get('src_file') and e['args'].get('src_func') for e in tasks)
    ranges = [(e['ts'], e['ts']+e['dur']) for e in tasks]
    assert abs(length(union(ranges))-sum(e['dur'] for e in tasks)) < 1e-5, 'GPU_TASK_OVERLAP'
    command = [e for e in tasks if e['args']['src_file'].startswith('gpu/command_buffer/service/')]
    assert command, 'COMMAND_SERVICE_NOT_OBSERVED'
    other = [e for e in tasks if e not in command]
    groups = dict(commandService=union([(e['ts'],e['ts']+e['dur']) for e in command]),
                  otherGpuThread=union([(e['ts'],e['ts']+e['dur']) for e in other]))
    calls = native['rows']
    assert len({r['id'] for r in calls}) == len(calls)
    selected = [r for r in calls if r['method'] in {'getError', 'activity'}]
    assert selected and all(r['startUs'] <= r['endUs'] and abs((r['endUs']-r['startUs'])/1000-r['wallMs']) < 1e-7 for r in selected)
    assert abs(length(union([(r['startUs'],r['endUs']) for r in selected]))/1000-sum(r['wallMs'] for r in selected)) < 1e-5
    messages = {}
    for name, thread in io.items():
        messages[name] = [e for e in events if e.get('pid') == thread['pid'] and e.get('tid') == thread['tid'] and e['ph'] == 'X' and
                         e.get('args',{}).get('chrome_mojo_event_info',{}).get('mojo_interface_tag') == 'gpu.mojom.GpuChannel']
    assert messages['gpuIO'] and messages['rendererIO'], 'GPU_CHANNEL_MESSAGES_MISSING'
    result = []
    for row in selected:
        a,b = row['startUs'],row['endUs']
        overlap = {k+'Ms':length(clipped(v,a,b))/1000 for k,v in groups.items()}
        overlap['noObservedGpuTaskMs'] = row['wallMs']-sum(overlap.values())
        assert all(v >= -1e-7 for v in overlap.values())
        contained = [e for e in command if a <= e['ts'] <= e['ts']+e['dur'] <= b]
        result.append(dict(id=row['id'],scope=row['scope'],method=row['method'],wallMs=row['wallMs'],
          overlap=overlap,fullyContainedCommandTasks=len(contained),
          fullyContainedCommandWallMs=sum(e['dur'] for e in contained)/1000,
          fullyContainedCommandThreadMs=sum(e['tdur'] for e in contained)/1000,
          commandThreadExceedsWall=sum(e['tdur']>e['dur'] for e in contained),
          messages={k:sum(a <= e['ts'] <= e['ts']+e['dur'] <= b for e in v) for k,v in messages.items()}))
    by_scope = {}
    for scope,method in sorted({(r['scope'],r['method']) for r in result}):
        rows = [r for r in result if r['scope']==scope and r['method']==method]
        by_scope[scope+':'+method] = dict(calls=len(rows), wallMs=sum(r['wallMs'] for r in rows),
          overlap={k:sum(r['overlap'][k] for r in rows) for k in rows[0]['overlap']},
          fullyContainedCommandTasks=sum(r['fullyContainedCommandTasks'] for r in rows),
          fullyContainedCommandWallMs=sum(r['fullyContainedCommandWallMs'] for r in rows),
          fullyContainedCommandThreadMs=sum(r['fullyContainedCommandThreadMs'] for r in rows),
          commandThreadExceedsWall=sum(r['commandThreadExceedsWall'] for r in rows),
          callsWithGpuMessages=sum(r['messages']['gpuIO']>0 for r in rows),
          callsWithRendererReplies=sum(r['messages']['rendererIO']>0 for r in rows))
    return dict(gpuThread=gpu, ioThreads=io, groups=by_scope, rows=result,
                gpuTaskSources=dict(collections.Counter(e['args']['src_file']+':'+e['args']['src_func'] for e in tasks)))


folder=pathlib.Path(sys.argv[1]).resolve()
trace_path, browser_path, native_path = [folder/name for name in ('browser-task-trace.json','focused-browser-queue-analysis.json','focused-gl-state-query-analysis.json')]
trace,browser,native = map(read,(trace_path,browser_path,native_path))
assert len(native['negativeControls']) == 8 and len(browser['negativeControls']) == 9
result=analyze(trace,browser,native)
def gpu_task(t):
    return next(e for e in t['traceEvents'] if e.get('pid')==result['gpuThread']['pid'] and e.get('tid')==result['gpuThread']['tid'] and e['ph']=='X' and e['name']=='ThreadControllerImpl::RunTask')
negative=[]
for name,mutate in [
    ('missing-gpu-thread',lambda t,n:t.__setitem__('traceEvents',[e for e in t['traceEvents'] if not(e.get('name')=='thread_name' and e['args'].get('name')=='CrGpuMain')])),
    ('negative-gpu-duration',lambda t,n:gpu_task(t).__setitem__('dur',-1)),
    ('missing-thread-duration',lambda t,n:gpu_task(t).pop('tdur')),
    ('duplicate-gpu-task',lambda t,n:t['traceEvents'].append(copy.deepcopy(gpu_task(t)))),
    ('missing-source',lambda t,n:gpu_task(t)['args'].pop('src_file')),
    ('duplicate-native-pair',lambda t,n:n['rows'].append(copy.deepcopy(n['rows'][0]))),
    ('missing-channel-messages',lambda t,n:t.__setitem__('traceEvents',[e for e in t['traceEvents'] if not e.get('args',{}).get('chrome_mojo_event_info')])),
]:
    t,n=copy.deepcopy(trace),copy.deepcopy(native);mutate(t,n)
    try:analyze(t,browser,n)
    except AssertionError:negative.append(name)
    else:raise AssertionError(name)
hashes={}
for report in (browser,native):
    for p,digest in report['hashes'].items():
        assert hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()==digest
        hashes[p]=digest
for p in (trace_path,browser_path,native_path,base_path,pathlib.Path(__file__).resolve(),pathlib.Path('docs/development/contracts/N08-GL-SERVICE-FOCUSED.json').resolve()):
    hashes[str(p)]=hashlib.sha256(p.read_bytes()).hexdigest()
record=dict(identity='n08-gl-service-overlap/1',status='OBSERVED_CROSS_THREAD_OVERLAP_NOT_REQUEST_CAUSALITY',qualification='NOT_RUN',
            **result,negativeControls=negative,hashes=hashes,
            limitations=['No unique request IDs or command-buffer IDs in this trace. IPC hash is a method identity, not a request correlation ID.',
              'GPU-process main-thread CPU work is not hardware GPU execution. Temporal overlap does not establish which command the renderer waits for.',
              'Only fully contained GPU tasks contribute thread time; no prorating CPU duration for clipped tasks. Wall overlap is exclusive within GPU thread, not across threads.',
              'NoObservedGpuTask is not proof of idle, driver wait or OS preemption. All thread-duration anomalies retained.'])
out=folder/'focused-gl-service-overlap-analysis.json'
with out.open('x',encoding='utf-8') as f:json.dump(record,f,indent=2);f.write('\n')
print(json.dumps(dict(path=str(out),groups=result['groups'],negativeControls=negative)))
