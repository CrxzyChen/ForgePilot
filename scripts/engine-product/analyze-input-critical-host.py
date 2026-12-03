"""Owner-local host/RPC phases, joined to the exact renderer input cohort."""
from pathlib import Path
import copy,hashlib,json,math,statistics,sys
from analyze_input_worker_support import validate as validate_rpc

root=Path.cwd();folder=Path(sys.argv[1]).resolve()
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8-sig'))
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
raw=read(folder/'result.json');host=read(folder/'input-host-stages.json')
rpc=read(folder/'input-worker-stages.json');pid=read(folder/'startup.json')['pid']
assert host==raw['hostInputStages'] and rpc==raw['workerInputStages']

def validate_host(h,r):
    assert h['identity']=='n08-input-host-stages/1' and h['pid']==pid and h['threadId']==0
    assert h['overflow']==0 and len(h['rows'])==720 and len(r['inputs'])==120
    names=['queued','request','reply','committed','publishing','published']
    grouped={};last=-1
    for stage,time,audit,sequence,tick in h['rows']:
        assert isinstance(time,(int,float)) and math.isfinite(time) and time>=last
        last=time;grouped.setdefault((audit,sequence),[]).append((stage,time,tick))
    assert h['flushedAt']>=last and len(grouped)==120
    result=[]
    for index,row in enumerate(r['inputs']):
        ack=row['ack'];events=grouped[(ack['auditId'],ack['inputSequence'])]
        assert [e[0]for e in events]==names and all(e[2]==ack['tick']for e in events)
        times={e[0]:e[1]for e in events}
        phases={a+'->'+b:times[b]-times[a]for a,b in zip(names,names[1:])}
        result.append(dict(index=index,sequence=ack['inputSequence'],tick=ack['tick'],times=times,durationsMs=phases,
                           queuedToPublishedMs=times['published']-times['queued']))
    return result

rows=validate_host(host,raw);worker=validate_rpc(rpc,raw)
controls=[]
for name,mutation in [
    ('missing-stage',lambda h:h['rows'].pop()),
    ('duplicate-stage',lambda h:h['rows'][1].__setitem__(0,'queued')),
    ('wrong-audit',lambda h:h['rows'][0].__setitem__(2,'wrong')),
    ('wrong-sequence',lambda h:h['rows'][0].__setitem__(3,999)),
    ('wrong-tick',lambda h:h['rows'][0].__setitem__(4,999)),
    ('backwards-clock',lambda h:h['rows'][1].__setitem__(1,0)),
    ('nonfinite-clock',lambda h:h['rows'][1].__setitem__(1,math.nan)),
    ('wrong-owner',lambda h:h.__setitem__('pid',-1)),
    ('worker-clock',lambda h:h.__setitem__('threadId',1)),
    ('overflow',lambda h:h.__setitem__('overflow',1)),
]:
    broken=copy.deepcopy(host);mutation(broken)
    try:validate_host(broken,raw)
    except(AssertionError,KeyError):controls.append(name)
    else:raise AssertionError(name)

def stats(values):
    values=sorted(values)
    return dict(samples=len(values),mean=statistics.mean(values),p50=values[math.ceil(.5*len(values))-1],
                p95=values[math.ceil(.95*len(values))-1],maximum=values[-1])

def summarize(indices):
    return dict(host={key:stats(rows[i]['durationsMs'][key]for i in indices)for key in rows[0]['durationsMs']},
                queuedToPublished=stats(rows[i]['queuedToPublishedMs']for i in indices),
                rpc={key:stats(worker[i]['durationsMs'][key]for i in indices)for key in worker[0]['durationsMs']})

critical=read(folder/'input-critical-path-analysis.json')
indices=[r['index']for r in critical['rows']]
assert len(indices)>=3 and len(indices)==len(set(indices))
joined=[]
for renderer in critical['rows']:
    i=renderer['index'];h,w=rows[i],worker[i]
    assert h['sequence']==w['sequence']==renderer['inputSequence']
    assert h['tick']==w['tick']==renderer['ackTick']
    # The difference of nested complete durations is an enclosing remainder,
    # never a timestamp alignment or a claim that it is all IPC deserialization.
    outer=renderer['phases']['invocationToApplied']['ms'];inner=h['queuedToPublishedMs']
    assert outer+.2>=inner
    joined.append(dict(index=i,rendererInvocationToAppliedMs=outer,host=h,rpc=w,
                       enclosingDurationDifferenceMs=outer-inner))
files=[folder/name for name in ['result.json','input-host-stages.json','input-worker-stages.json','startup.json',
                               'input-critical-path-analysis.json','input-worker-stages-analysis.json']]
files += [Path(__file__),root/'scripts/engine-product/analyze_input_worker_support.py',
          root/'docs/development/contracts/N08-INPUT-CRITICAL-HOST.json']
worker_analysis=read(folder/'input-worker-stages-analysis.json')
assert len(worker_analysis['negativeControls'])==12
report=dict(identity='n08-input-critical-host-analysis/1',status='FULL120_HOST_RPC_AND_EXACT_RENDERER_SUBSET',
            productionChanged=False,qualification='NOT_RUN',all120=summarize(range(120)),rendererSubset=summarize(indices),
            joined=joined,hostNegativeControls=controls,workerNegativeControls=worker_analysis['negativeControls'],
            enclosingDifferenceMs=stats(r['enclosingDurationDifferenceMs']for r in joined),
            limitations=[
                'All stage differences use one owner clock. The same-request duration remainder combines queueing, transport, serialization and deserialization.',
                'Renderer enclosure minus host duration combines outbound IPC/admission and host-publication-to-renderer-delivery. It is not an absolute timestamp alignment and cannot split those directions.',
                'Native-request wall time includes pipe transport, native execution, encoding and parsing, not pure simulation or CPU time.',
                'Trace-enabled capture is diagnostic. Browser wall enclosures are overlaps, not exclusive causes. No ordinary qualification or production speedup.',
            ],hashes={str(p.resolve()):sha(p)for p in files})
out=folder/'input-critical-host-analysis.json'
with out.open('x',encoding='utf-8')as f:json.dump(report,f,indent=2);f.write('\n')
print(json.dumps(dict(path=str(out),all120=report['all120'],rendererSubset=report['rendererSubset'],
                      enclosingDifferenceMs=report['enclosingDifferenceMs'])))
