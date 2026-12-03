"""Address every observed isolate; shared process RSS is never summed."""
from collections import defaultdict
import hashlib
import json
from pathlib import Path
from statistics import median
import sys

hashes={}
def data(path,lines=False):
    path=Path(path).resolve();raw=path.read_bytes();hashes[str(path)]=hashlib.sha256(raw).hexdigest()
    return [json.loads(line) for line in raw.splitlines()] if lines else json.loads(raw)
record_path=Path(sys.argv[1]).resolve();record=data(record_path)
assert record['identity']=='engine-native-control-isolate-attribution/1'
assert record['status']=='RECORDED_DIAGNOSTIC' and record['errors']==record['changedInputs']==[]
for p,h in {**record['hashes'],**record['artifactHashes']}.items():assert hashlib.sha256(Path(p).read_bytes()).hexdigest()==h,p
assert len(record['collectors'])==1 and len(record['diagnostics'])==2
collector_path=Path(record['collectors'][0]['path']);collector=data(collector_path)
assert collector['identity']=='engine-native-control-diagnostic-memory/1' and collector['diagnostic'] is True
assert collector['status']=='RECORDED' and collector['retirement']['status']=='OBSERVED_OWNERS_RETIRED'
actor=data(collector['actorReceipt']['path'])
assert actor['status']=='PASS' and len(actor['cases'])==4 and all(c['status']=='PASS' for c in actor['cases'])
assert actor['failures']==actor['skips']==actor['changedInputs']==[]
events=data(collector_path.parent/'memory-window-events.jsonl',True)
owners=[]
for report in record['diagnostics']:
    assert Path(report['project']).parent.name=='2d' and report['status']=='RECORDED_DIAGNOSTIC'
    controls=[c for c in collector['controls'] if c['pid']==report['pid']]
    assert len(controls)==1 and controls[0]['binding']['preset']=='2d'
    assert controls[0]['binding']['source']=='BIRTH_CHECKED_NATIVE_CHILD_AND_IMAGE'
    root=Path(report['profiles'][0]['path']).parent;rows=data(root/'counters.jsonl',True)
    assert [r['sequence'] for r in rows]==list(range(report['rows'])) and rows[-1]['kind']=='final'
    assert all(r['pid']==report['pid'] and r['threadId']==report['threadId'] and r['isMainThread']==report['isMainThread'] for r in rows)
    groups=[]
    for i,event in enumerate(events):
        if event['preset']!='2d' or event['boundary']!='begin':continue
        end=events[i+1];assert end['boundary']=='end'
        assert all(end[k]==event[k] for k in ['preset','phase','direction','block'])
        within=[r for r in rows if event['afterUnixMs']+1<=r['unixMs']<end['beforeUnixMs']]
        periodic=[r for r in within if r['kind']=='periodic'];assert periodic,(report['threadId'],event)
        groups.append(dict(phase=event['phase'],direction=event['direction'],block=event['block'],samples=len(periodic),
            medianMiB={k:median(r['memory'][k] for r in periodic)/1048576 for k in ['heapTotal','heapUsed','external','arrayBuffers']},
            sharedProcessRssMedianMiB=median(r['memory']['rss'] for r in periodic)/1048576,
            spaces=[dict(name=s['space_name'],**{label:median(next(v[field] for v in r['spaces'] if v['space_name']==s['space_name']) for r in periodic)/1048576
                for label,field in [('usedMiB','space_used_size'),('sizeMiB','space_size'),('physicalMiB','physical_space_size')]}) for s in periodic[0]['spaces']],
            gcNotifications=[r['gc'] for r in within if r['kind']=='gc-notification']))
    assert len(groups)==8
    profiles=[]
    for ref in report['profiles']:
        sampled=data(ref['path']);sites=defaultdict(int);stacks=[]
        assert sampled['pid']==report['pid']
        def visit(node,parents):
            frame=node['callFrame'];chain=parents+[frame];size=node['selfSize'];assert size>=0
            if size:
                owner=next((f for f in reversed(chain) if '/engine-mcp/' in f.get('url','').replace('\\','/')),frame)
                sites[(owner.get('url',''),owner['functionName'],owner['lineNumber']+1)]+=size
                stacks.append(dict(estimatedBytes=size,frames=chain))
            for child in node.get('children',[]):visit(child,chain)
        visit(sampled['profile']['head'],[])
        profiles.append(dict(label=ref['label'],path=ref['path'],estimatedMiB=sum(sites.values())/1048576,
            sites=[dict(url=k[0],function=k[1],line=k[2],estimatedMiB=v/1048576) for k,v in sorted(sites.items(),key=lambda x:x[1],reverse=True)],
            stacks=sorted(stacks,key=lambda s:s['estimatedBytes'],reverse=True)))
    for direction in ['forward','restore']:
        assert [(p['label']['boundary'],p['label']['block']) for p in profiles if p['label'].get('direction')==direction]==[('begin',0),('end',0),('end',1),('end',2)]
    owners.append(dict(pid=report['pid'],birth=controls[0]['birth'],threadId=report['threadId'],isMainThread=report['isMainThread'],resourceLimits=report['resourceLimits'],
        groups=groups,profiles=profiles,boundaryLagMs=[r['observedLagMs'] for r in rows if r['kind']=='observed-group-boundary']))
assert len({o['pid'] for o in owners})==1 and len({o['threadId'] for o in owners})==2 and {o['isMainThread'] for o in owners}=={True,False}
hashes[str(Path(__file__).resolve())]=hashlib.sha256(Path(__file__).read_bytes()).hexdigest()
result=dict(identity='engine-native-control-isolate-attribution-analysis/1',status='ANALYZED',owners=owners,hashes=hashes,qualification='NOT_RUN',formalAdmission=False,
    nativeCoverage=collector['coverage'],originalFunctionalCases=4,
    limitations=['Both isolates share one process RSS; do not sum it. Isolate heap/external counters are not a whole-process private-commit census.',
        'Sampling weights estimate surviving sampled allocations, not total traffic or exact retaining paths. HeapUsed may include unreachable objects pending natural GC.',
        'Inspector observation perturbs memory and timing. No diagnostic value substitutes for the failed unprofiled numerical capture.'])
output=record_path.parent/'analysis.json';output.write_text(json.dumps(result,indent=2),encoding='utf8')
print(json.dumps(dict(result=str(output),status=result['status'],owners=[dict(threadId=o['threadId'],isMainThread=o['isMainThread'],groups=o['groups'],profiles=[dict(label=p['label'],estimatedMiB=p['estimatedMiB'],sites=p['sites'][:4]) for p in o['profiles']]) for o in owners])))
