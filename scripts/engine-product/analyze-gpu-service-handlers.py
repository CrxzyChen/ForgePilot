"""Disjoint command-handler wall scopes; missing CPU clocks remain unavailable."""
import collections
import copy
import hashlib
import importlib.util
import json
import math
import pathlib
import sys

base_path=pathlib.Path('scripts/engine-product/analyze-browser-task-trace.py').resolve()
spec=importlib.util.spec_from_file_location('intervals',base_path)
base=importlib.util.module_from_spec(spec);spec.loader.exec_module(base)
read,union,clipped,length=base.read,base.union,base.clipped,base.length


def analyze(trace,browser,native):
    events=trace['traceEvents'];owner=browser['renderer']
    threads=[e for e in events if e['name']=='thread_name' and e['args'].get('name')=='CrGpuMain']
    assert len(threads)==1 and threads[0]['pid']!=owner['pid']
    gpu=threads[0]
    tasks=[e for e in events if e['pid']==gpu['pid'] and e['tid']==gpu['tid'] and e['ph']=='X' and e['name']=='ThreadControllerImpl::RunTask']
    services=[e for e in events if e['pid']==gpu['pid'] and e['tid']==gpu['tid'] and e['ph']=='X' and e['name']=='CommandBufferService:PutChanged']
    waits=[e for e in events if e['pid']==owner['pid'] and e['tid']==owner['tid'] and e['ph']=='X' and e['name']=='ImplementationBase::WaitForCmd']
    assert tasks and services and waits
    for rows in (tasks,services,waits):
        assert all(all(isinstance(e.get(k),(int,float)) and math.isfinite(e[k]) and e[k]>=0 for k in ('ts','dur')) for e in rows)
        assert all('tdur' not in e or isinstance(e['tdur'],(int,float)) and math.isfinite(e['tdur']) and e['tdur']>=0 for e in rows)
        assert abs(length(union([(e['ts'],e['ts']+e['dur']) for e in rows]))-sum(e['dur'] for e in rows))<1e-5
    families={'WebGL':[],'RendererMainThread':[],'RendererRasterWorker':[]}
    for e in services:
        handler=e['args'].get('handler','')
        family=handler.removeprefix('.').split('-0x')[0]
        assert family in families and '-0x' in handler,'UNKNOWN_HANDLER'
        assert any(t['ts']<=e['ts']<=e['ts']+e['dur']<=t['ts']+t['dur'] for t in tasks),'SERVICE_WITHOUT_TASK'
        families[family].append(e)
    assert all(families.values())
    task_spans=union([(e['ts'],e['ts']+e['dur']) for e in tasks])
    wait_spans=union([(e['ts'],e['ts']+e['dur']) for e in waits])
    spans={k:union([(e['ts'],e['ts']+e['dur']) for e in v]) for k,v in families.items()}
    selected=[r for r in native['rows'] if r['method'] in {'getError','activity'}]
    assert selected and len({r['id'] for r in selected})==len(selected)
    assert abs(length(union([(r['startUs'],r['endUs']) for r in selected]))/1000-sum(r['wallMs'] for r in selected))<1e-5
    rows=[]
    for r in selected:
        a,b=r['startUs'],r['endUs'];assert a<=b
        observed=length(clipped(task_spans,a,b))/1000
        overlap={k+'Ms':length(clipped(v,a,b))/1000 for k,v in spans.items()}
        overlap['otherGpuTaskMs']=observed-sum(overlap.values())
        overlap['noObservedGpuTaskMs']=r['wallMs']-observed
        assert all(v>=-1e-7 for v in overlap.values()) and abs(sum(overlap.values())-r['wallMs'])<1e-7
        rows.append(dict(id=r['id'],scope=r['scope'],method=r['method'],wallMs=r['wallMs'],overlap=overlap,
                         rendererWaitForCmdMs=length(clipped(wait_spans,a,b))/1000))
    groups={}
    for scope,method in sorted({(r['scope'],r['method']) for r in rows}):
        values=[r for r in rows if r['scope']==scope and r['method']==method]
        groups[scope+':'+method]=dict(calls=len(values),wallMs=sum(r['wallMs'] for r in values),
          overlap={k:sum(r['overlap'][k] for r in values) for k in values[0]['overlap']},
          rendererWaitForCmdMs=sum(r['rendererWaitForCmdMs'] for r in values))
    clocks={name:dict(events=len(rows),missingThreadDuration=sum('tdur' not in e for e in rows),
                     threadExceedsWall=sum(e.get('tdur',0)>e['dur'] for e in rows)) for name,rows in [('gpuTasks',tasks),('handlers',services),('rendererWaits',waits)]}
    return dict(gpuThread=dict(pid=gpu['pid'],tid=gpu['tid']),renderer=owner,groups=groups,rows=rows,
                clockAvailability=clocks,handlers={k:len(v) for k,v in families.items()})


folder=pathlib.Path(sys.argv[1]).resolve()
paths=[folder/n for n in ('browser-task-trace.json','focused-browser-queue-analysis.json','focused-gl-state-query-analysis.json')]
trace,browser,native=map(read,paths)
assert len(browser['negativeControls'])==9 and len(native['negativeControls'])==8
result=analyze(trace,browser,native)
def service(t):return next(e for e in t['traceEvents'] if e['name']=='CommandBufferService:PutChanged' and e['ph']=='X')
negative=[]
for name,mutate in [
 ('missing-gpu-thread',lambda t,n:t.__setitem__('traceEvents',[e for e in t['traceEvents'] if not(e['name']=='thread_name' and e['args'].get('name')=='CrGpuMain')])),
 ('unknown-handler',lambda t,n:service(t)['args'].__setitem__('handler','.Unknown-0x1')),
 ('negative-service-duration',lambda t,n:service(t).__setitem__('dur',-1)),
 ('duplicate-service',lambda t,n:t['traceEvents'].append(copy.deepcopy(service(t)))),
 ('wrong-service-thread',lambda t,n:[e.__setitem__('tid',-1) for e in t['traceEvents'] if e['name']=='CommandBufferService:PutChanged']),
 ('missing-renderer-wait',lambda t,n:t.__setitem__('traceEvents',[e for e in t['traceEvents'] if e['name']!='ImplementationBase::WaitForCmd'])),
 ('duplicate-native-call',lambda t,n:n['rows'].append(copy.deepcopy(next(r for r in n['rows'] if r['method']=='getError')))),
]:
    t,n=copy.deepcopy(trace),copy.deepcopy(native);mutate(t,n)
    try:analyze(t,browser,n)
    except AssertionError:negative.append(name)
    else:raise AssertionError(name)
altered=copy.deepcopy(trace)
target=next(e for e in altered['traceEvents'] if e['name']=='CommandBufferService:PutChanged' and 'tdur' in e)
target.pop('tdur')
assert analyze(altered,browser,native)['clockAvailability']['handlers']['missingThreadDuration']==result['clockAvailability']['handlers']['missingThreadDuration']+1
hashes={}
for report in (browser,native):
    for path,digest in report['hashes'].items():
        assert hashlib.sha256(pathlib.Path(path).read_bytes()).hexdigest()==digest;hashes[path]=digest
for p in (*paths,base_path,pathlib.Path(__file__).resolve(),pathlib.Path('docs/development/contracts/N08-GPU-SERVICE-HANDLERS.json').resolve()):hashes[str(p)]=hashlib.sha256(p.read_bytes()).hexdigest()
record=dict(identity='n08-gpu-service-handler-attribution/1',status='DISJOINT_HANDLER_WALL_OVERLAP_CPU_NOT_COMPLETELY_AVAILABLE',qualification='NOT_RUN',
            **result,negativeControls=negative,availabilityControl='missing-handler-tdur-increases-unavailable-count',hashes=hashes,
            limitations=['GPU handler overlap is observed CPU-side service wall time, not hardware GPU execution or proven request causality.',
              'Renderer WaitForCmd overlaps GPU service work across threads; those measurements are not additive.',
              'GC/Blink message work NOT_COLLECTED here. Missing thread durations remain explicit; no imputed CPU sums.',
              'WebGL/RendererMainThread/RendererRasterWorker are actual handler prefixes. This trace does not separate Studio UI repaint from screenshot-induced raster work.'])
out=folder/'gpu-service-handler-analysis.json'
with out.open('x',encoding='utf-8') as stream:json.dump(record,stream,indent=2);stream.write('\n')
print(json.dumps(dict(path=str(out),groups=result['groups'],clocks=result['clockAvailability'],negativeControls=negative)))
