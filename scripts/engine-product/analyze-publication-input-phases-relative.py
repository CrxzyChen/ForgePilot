"""Disjoint native/browser attribution for the actual first20 input intervals."""
import collections
import copy
import hashlib
import importlib.util
import json
import pathlib
import statistics
import sys

base_path=pathlib.Path('scripts/engine-product/analyze-browser-task-trace.py').resolve()
spec=importlib.util.spec_from_file_location('intervals',base_path);base=importlib.util.module_from_spec(spec);spec.loader.exec_module(base)
union,clipped,length,read=base.union,base.clipped,base.length,base.read

def analyze(raw,instances,browser,native,trace):
    assert raw['status']=='PASS' and len(raw['inputs'])==len(raw['inputRendererTimes'])==120
    assert len(instances['negativeControls'])==10 and len(browser['negativeControls'])==9 and len(native['negativeControls'])==8
    owner=browser['renderer'];offset=browser['markMapping']['offsetUs']
    events=[e for e in trace['traceEvents'] if (e.get('pid'),e.get('tid'))==(owner['pid'],owner['tid'])]
    lo=next(e['ts'] for e in events if e.get('name')=='n08-task-start');hi=next(e['ts'] for e in events if e.get('name')=='n08-task-end')
    origin=lo;lo=0;hi-=origin;offset-=origin
    groups=dict(gc=[],glError=[],glActivity=[],glStateQuery=[],glOther=[],deserialize=[],serialize=[],script=[],layoutPaint=[],otherObserved=[])
    assert len({c['id'] for c in native['rows']})==len(native['rows'])
    for c in native['rows']:
        assert lo<=c['startUs']-origin<=c['endUs']-origin<=hi
        group='glError' if c['method']=='getError' else 'glActivity' if c['method']=='activity' else 'glOther' if c['method'] in ('flush','clientWaitSync','fenceSync','getBufferSubData','readPixels') else 'glStateQuery'
        groups[group].append((c['startUs']-origin,c['endUs']-origin))
    for e in events:
        if e.get('ph')!='X':continue
        name=e['name'];assert e['dur']>=0
        group=('gc' if name in ('MinorGC','MajorGC') or name.startswith('V8.GC') else
            'deserialize' if name=='SerializedScriptValueFactory::deserialize' else
            'serialize' if name=='SerializedScriptValueFactory::create' else
            'script' if name in ('FunctionCall','RunMicrotasks','EvaluateScript','EvaluateModule') else
            'layoutPaint' if name in ('UpdateLayoutTree','Layout','PrePaint','Paint','Layerize','UpdateLayerTree') else 'otherObserved')
        groups[group].append((e['ts']-origin,e['ts']-origin+e['dur']))
    groups={k:union(v) for k,v in groups.items()}
    scalar=raw['presentationInputTrace']['rows'];rows=[];phase_ranges=collections.defaultdict(list)
    for i in range(20):
        ack=raw['inputs'][i]['ack'];start=raw['inputRendererTimes'][i]['started']
        assert ack['inputSequence']==i+1
        commits=[e for e in scalar if e[0]==9 and e[4]==ack['inputSequence']];assert len(commits)==1
        commit=commits[0];assert start<=commit[1] and commit[3]>ack['tick']
        pubs=[e for e in scalar if e[0]==14 and e[1]>=commit[1] and e[3]>=commit[3]];assert pubs
        pub=pubs[0]
        frames=[f for f in instances['frames'] if f['tick']==pub[3] and commit[1]<=f['publishedAt']<=pub[1]];assert len(frames)==1
        frame=frames[0];assert commit[1]<=frame['startedAt']<=frame['publishedAt']<=pub[1]
        spans=[('inputToCommit',start,commit[1]),('commitToTargetStart',commit[1],frame['startedAt'])]
        spans.extend((v['kind'],v['start'],v['end']) for v in instances['intervals'] if v['instance']==frame['id'] and not v['kind'].startswith('betweenInstances'))
        spans.append(('publicationMarkerTail',frame['publishedAt'],pub[1]))
        spans.sort(key=lambda x:(x[1],x[2]))
        assert abs(spans[0][1]-start)<1e-7 and abs(spans[-1][2]-pub[1])<1e-7
        assert all(a<=b for _,a,b in spans) and all(abs(a[2]-b[1])<1e-7 for a,b in zip(spans,spans[1:]))
        assert lo<=start*1000+offset<=pub[1]*1000+offset<=hi
        phase_ms=collections.Counter()
        for kind,a,b in spans:
            phase_ms[kind]+=b-a;phase_ranges[kind].append((a*1000+offset,b*1000+offset))
        assert abs(sum(phase_ms.values())-(pub[1]-start))<1e-7
        rows.append(dict(index=i,sequence=ack['inputSequence'],commitTick=commit[3],publishedTick=pub[3],instance=frame['id'],start=start,publishedAt=pub[1],totalMs=pub[1]-start,phaseMs=dict(phase_ms)))
    assert all(a['publishedAt']<=b['start'] for a,b in zip(rows,rows[1:]))
    phases={}
    for kind,spans in phase_ranges.items():
        ranges=union(spans);assert abs(length(ranges)-sum(b-a for a,b in spans))<1e-5
        covered=[];exclusive={}
        for name,source in groups.items():
            hit=union([p for a,b in ranges for p in clipped(source,a,b)])
            combined=union(covered+hit);exclusive[name]=(length(combined)-length(covered))/1000;covered=combined
        total=length(ranges)/1000;exclusive['uncovered']=(length(ranges)-length(covered))/1000
        assert all(v>=-1e-7 for v in exclusive.values()) and abs(sum(exclusive.values())-total)<1e-7
        phases[kind]=dict(totalMs=total,exclusiveMs=exclusive)
    total=sum(r['totalMs'] for r in rows);assert abs(sum(p['totalMs'] for p in phases.values())-total)<1e-7
    return dict(inputs=20,totalMs=total,meanMs=total/20,p50Ms=statistics.median(r['totalMs'] for r in rows),rows=rows,phases=phases,priority=list(groups)+['uncovered'])

folder=pathlib.Path(sys.argv[1]).resolve()
paths=[folder/n for n in ('result.json','presentation-instances-analysis.json','retained-browser-queue-analysis.json','gl-state-query-analysis.json','browser-task-trace.json')]
raw,instances,browser,native,trace=map(read,paths)
result=analyze(raw,instances,browser,native,trace);negative=[]
for name,mutate in [
    ('missing-commit',lambda r,f,n:r['presentationInputTrace']['rows'].remove(next(e for e in r['presentationInputTrace']['rows'] if e[0]==9))),
    ('wrong-input-sequence',lambda r,f,n:r['inputs'][0]['ack'].__setitem__('inputSequence',99)),
    ('missing-phase',lambda r,f,n:f.__setitem__('intervals',[v for v in f['intervals'] if v['kind']!='activeStep'])),
    ('reverse-phase',lambda r,f,n:[v.__setitem__('end',v['start']-1) for v in f['intervals']]),
    ('wrong-frame-tick',lambda r,f,n:[v.__setitem__('tick',-1) for v in f['frames']]),
    ('duplicate-native',lambda r,f,n:n['rows'].append(copy.deepcopy(n['rows'][0]))),
    ('native-outside-window',lambda r,f,n:n['rows'][0].__setitem__('startUs',0)),
]:
    r,f,n=copy.deepcopy(raw),copy.deepcopy(instances),copy.deepcopy(native);mutate(r,f,n)
    try:analyze(r,f,browser,n,trace)
    except AssertionError:negative.append(name)
    else:raise AssertionError(name)
hashes={}
for report in (instances,browser,native):
    for p,h in report['hashes'].items():
        assert hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()==h;hashes[p]=h
for p in paths+[base_path,pathlib.Path(__file__).resolve(),pathlib.Path('docs/development/contracts/N08-PUBLICATION-NATIVE-TRACE.json').resolve()]:hashes[str(p)]=hashlib.sha256(p.read_bytes()).hexdigest()
record=dict(identity='n08-publication-input-phases/1',status='FIRST20_INPUT_INTERVALS_EXCLUSIVELY_PARTITIONED',qualification='NOT_RUN',**result,negativeControls=negative,
    limitations=['Renderer input entry to instrumented GL publication only; no IPC-before-entry, compositor or physicalscanout claim.',
        'Selected native spans include marker/argument overhead; script remainder includes uninstrumented native work. Generic browser spans/uncovered gaps are not proof of idle orGPU.',
        'All categories are wall-time intersections under explicit priority; not CPU or hardwareGPU attribution.',
        'Diagnostic first20 inputs cannot establish full120 ordinary latency qualification.'],hashes=hashes)
out=folder/'publication-input-phases-relative.json'
with out.open('x',encoding='utf-8') as f:json.dump(record,f,indent=2)
print(json.dumps(dict(path=str(out),inputs=20,totalMs=result['totalMs'],meanMs=result['meanMs'],p50Ms=result['p50Ms'],phases=result['phases'],negativeControls=negative)))
