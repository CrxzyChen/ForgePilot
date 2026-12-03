"""Compare isolated startup policies without adopting them or rewriting RSS verdicts."""
import hashlib
import json
from pathlib import Path
import sys
import tempfile
from PIL import Image

def read(p): return json.loads(Path(p).read_text(encoding='utf8'))
def sha(p): return hashlib.sha256(Path(p).read_bytes()).hexdigest()
inputs={}
def closure(p):
    d=read(p);inputs[str(p)]=sha(p)
    assert not d.get('changedInputs') and not d.get('skips')
    for f,h in (d['hashes']|d.get('artifactHashes',{})).items():
        assert sha(f)==h,f
        inputs[f]=h
    return d
reports=[]; roots=[]
for path,audit_path,mode in [(sys.argv[1],sys.argv[3],'default'),(sys.argv[2],sys.argv[4],'4')]:
    gate=closure(path);audit=closure(audit_path)
    assert gate['cases'][0]['status']=='PASS' and audit['status']=='PASS' and len(audit['cases'])==7
    assert str(Path(path)) in audit['hashes']
    root=Path(gate['cases'][0]['details']['receipt']).parent;roots.append(root)
    cycles=read(root/'cycles.json');backing=read(root/'host-backing.json');policy=read(root/'requested-policy.json')
    assert policy['mode']==mode and policy['jsFlags']==('--max-semi-space-size=4' if mode=='4' else '')
    assert len(cycles)==6 and len(backing)==12
    for i,row in enumerate(backing):
        assert row['cycle']==i//2 and row['frame']==(0 if i%2==0 else 60)
        assert row['width']==row['height']==1 and row['logical']==[1280,720]
        assert row['dpi']==[1,1.5,2][(i//2+i%2)%3]
    trace=read(root/'post-workload-trace.json');dump=read(root/'post-workload-dump.json')
    assert dump['afterCycles']==6 and dump['dump']['success'] and dump['forcedGc'] is False
    events=[e for e in trace['traceEvents'] if 'allocators' in e.get('args',{}).get('dumps',{})]
    assert len({(e['id'],e['ts']) for e in events})==1
    renderer=next(m['pid'] for m in dump['metrics'] if m['type']=='Tab')
    allocations={}
    for e in events:
        if e['pid']==renderer:
            for name,value in e['args']['dumps']['allocators'].items():
                assert name not in allocations
                allocations[name]={k:int(v['value'],16) for k,v in value.get('attrs',{}).items() if v.get('type')=='scalar' and v.get('units')=='bytes'}
    young=allocations['v8/main/heap/new_space'];assert young['size']>0
    rows=[{'cycle':c['cycle'],'usedMiB':c['closedHeap']['heap']['usedSize']/1048576,'capacityMiB':c['closedHeap']['heap']['totalSize']/1048576,'treeGrowthMiB':(c['afterCloseTree']['rssBytes']-cycles[0]['afterCloseTree']['rssBytes'])/1048576,'closeMs':c['closeMs']} for c in cycles]
    budgets=next(c['details'] for c in audit['cases'] if c['id']=='independent-original-first-warm-budget-verdict-preserved')
    assert gate['cases'][1]['status']==('PASS' if budgets['memoryBudget']==budgets['closeBudget']=='PASS' else 'FAIL')
    first=next(p for p in cycles[0]['afterCloseTree']['processes'] if p['pid']==renderer)
    last=next(p for p in cycles[-1]['afterCloseTree']['processes'] if p['pid']==renderer)
    assert first['birthFileTime100ns']==last['birthFileTime100ns']
    ticks=sum(c['committedTicks'] for c in cycles[1:])
    cpu=last['cpuMs']-first['cpuMs'];assert cpu>=0
    reports.append({'mode':mode,'gate':path,'audit':audit_path,'raw':str(root),'policy':policy,'backingSamples':12,'rows':rows,'budgets':budgets,'postWorkloadNewSpace':young,'rendererCpuAfterFirstWarmCloseMs':cpu,'subsequentMeasuredTicks':ticks,'rendererCpuPerMeasuredTickUpperBoundMs':cpu/ticks,'cpuScope':'Includes five open/close/capture cycles; excludes terminated native child CPU and is not steady performance/input latency.'})
for dpi in [1,1.5,2]:
    for method in ['cdp','electron']:
        with Image.open(roots[0]/f'capture-pair-{dpi}-{method}.png') as a,Image.open(roots[1]/f'capture-pair-{dpi}-{method}.png') as b:
            assert a.size==b.size==(200*dpi,24*dpi)
            assert a.convert('RGBA').tobytes()==b.convert('RGBA').tobytes(),(dpi,method)
control,candidate=reports
inputs[__file__]=sha(__file__)
result={'identity':'r16-studio-nursery-policy-analysis/1','status':'ANALYZED','qualification':'NOT_RUN','adopted':False,'arms':reports,'allSixStaticPngsExact':True,
        'postWorkloadYoungReservationDeltaBytes':candidate['postWorkloadNewSpace']['size']-control['postWorkloadNewSpace']['size'],
        'limits':'Two isolated diagnostic parents, one run per mode. Original every-cycle32MiB verdicts retained. Different V8 reservation is observed behavior, not a universal cap proof. Trace follows all RSS observations. No production policy adoption,30cycle/three-repeat,steady GC/CPU/input or larger-editor qualification.', 'hashes':inputs}
base=Path('artifacts/engine-functional/r16-studio-nursery-policy-analysis');base.mkdir(parents=True,exist_ok=True);out=Path(tempfile.mkdtemp(prefix='run-',dir=base))/'result.json';out.write_text(json.dumps(result,indent=2),encoding='utf8')
print(json.dumps({'path':str(out),'status':result['status'],'adopted':False,'arms':[{k:r[k] for k in ['mode','budgets','postWorkloadNewSpace','rendererCpuPerMeasuredTickUpperBoundMs']} for r in reports]}))
