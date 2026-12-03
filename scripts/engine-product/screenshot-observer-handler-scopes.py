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
    assert families['WebGL']  # Non-WebGL absence is an observed count, not proof of zero hardware work.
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


