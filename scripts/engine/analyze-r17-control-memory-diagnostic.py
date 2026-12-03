"""Report all original diagnostic groups and sampled allocation sites, no causal PASS."""
import argparse
from collections import defaultdict
import hashlib
import json
from pathlib import Path
from statistics import median

ROOT=Path(__file__).resolve().parents[2]


def main():
    parser=argparse.ArgumentParser();parser.add_argument('record',type=Path);args=parser.parse_args()
    hashes={}
    def read(path):
        path=Path(path).resolve();raw=path.read_bytes();hashes[str(path)]=hashlib.sha256(raw).hexdigest();return json.loads(raw)
    record=read(args.record)
    assert record['identity']=='r17-mixed-control-memory-diagnostic/1' and record['status']=='RECORDED_DIAGNOSTIC'
    assert len(record['diagnostics'])==len(record['collectors'])==1
    for p,h in {**record['hashes'],**record['artifactHashes']}.items():assert hashlib.sha256(Path(p).read_bytes()).hexdigest()==h,p
    diag=record['diagnostics'][0];root=Path(diag['profiles'][0]['path']).parent
    raw=(root/'counters.jsonl').read_bytes();hashes[str(root/'counters.jsonl')]=hashlib.sha256(raw).hexdigest()
    rows=[json.loads(x) for x in raw.splitlines()];assert [r['sequence'] for r in rows]==list(range(diag['rows']))
    assert all(r['pid']==diag['pid'] for r in rows) and rows[-1]['kind']=='final'
    collector=read(record['collectors'][0]['path']);actor=read(collector['actorReceipt']['path'])
    assert actor['status']=='PASS' and len(actor['cases'])==4 and actor['failures']==actor['skips']==actor['changedInputs']==[]
    mixed=[c for c in collector['controls'] if c['pid']==diag['pid']];assert len(mixed)==1
    marker_path=Path(record['collectors'][0]['path']).parent/'memory-window-events.jsonl'
    data=marker_path.read_bytes();hashes[str(marker_path)]=hashlib.sha256(data).hexdigest();events=[json.loads(x) for x in data.splitlines()]
    groups=[]
    for i,event in enumerate(events):
        if event['preset']!='mixed' or event['boundary']!='begin':continue
        end=events[i+1];assert end['boundary']=='end'
        samples=[r for r in rows if event['afterUnixMs']+1<=r['unixMs']<end['beforeUnixMs']]
        assert samples,(event['phase'],event['direction'],event['block'])
        groups.append(dict(phase=event['phase'],direction=event['direction'],block=event['block'],samples=len(samples),
            medianMiB={k:median(r['memory'][k] for r in samples)/1048576 for k in ('rss','heapTotal','heapUsed','external','arrayBuffers')},
            minimumHeapUsedMiB=min(r['memory']['heapUsed'] for r in samples)/1048576,
            gcNotifications=[r['gc'] for r in samples if r['kind']=='gc-notification']))
    profiles=[]
    for ref in diag['profiles']:
        report=read(ref['path']);sites=defaultdict(int);stacks=[]
        def visit(node,parents):
            frame=node['callFrame'];chain=parents+[frame];size=node['selfSize']
            if size:
                owner=next((f for f in reversed(chain) if '/studio/' in f.get('url','').replace('\\','/')),None)
                key=(owner or frame)
                sites[(key.get('url',''),key['functionName'],key['lineNumber']+1)]+=size
                stacks.append(dict(estimatedBytes=size,frames=chain))
            for child in node.get('children',[]):visit(child,chain)
        visit(report['profile']['head'],[])
        profiles.append(dict(label=ref['label'],path=ref['path'],totalSampledEstimateMiB=sum(sites.values())/1048576,
            sites=[dict(url=k[0],function=k[1],line=k[2],estimatedMiB=v/1048576) for k,v in sorted(sites.items(),key=lambda p:p[1],reverse=True)[:30]],
            largestStacks=sorted(stacks,key=lambda p:p['estimatedBytes'],reverse=True)[:10]))
    result=dict(identity='r17-mixed-control-memory-diagnostic-analysis/1',status='RECORDED_COUNTERS_AND_SAMPLED_SITES_ONLY',
        diagnostic=str(args.record.resolve()),pid=diag['pid'],birth=mixed[0]['birth'],groups=groups,profiles=profiles,
        originalFunctionalCases=4,nativeCoverage=collector['coverage'],hashes=hashes,qualification='NOT_RUN',formalAdmission=False,
        limits=['Diagnostic observation perturbs allocation and scheduling;not paired evidence or numeric qualification.',
                'HeapUsed is occupied heap,not proven reachability;arrayBuffers is already included in external.',
                'Sampling attribution is approximate surviving sampled allocations,not total allocated bytes or a retaining path.',
                'Keep natural GC and all groups. Never subtract observer bytes to manufacture qualification.'])
    p=Path(__file__).resolve();result['hashes'][str(p)]=hashlib.sha256(p.read_bytes()).hexdigest()
    target=args.record.parent/'analysis.json';target.write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    print(json.dumps(dict(result=str(target),groups=[{k:g[k] for k in ('phase','direction','block','medianMiB')} for g in groups],
        profiles=[dict(label=p['label'],totalSampledEstimateMiB=p['totalSampledEstimateMiB'],sites=p['sites'][:8]) for p in profiles]),ensure_ascii=False))


if __name__=='__main__':main()
