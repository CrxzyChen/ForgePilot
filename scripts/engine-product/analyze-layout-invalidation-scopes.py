"""Join measured layout phases to preceding invalidations without assigning CPU."""
from pathlib import Path
import collections,copy,hashlib,importlib.util,json,re,sys,tempfile
root=Path.cwd();folder=Path(sys.argv[1]).resolve();gatepath=Path(sys.argv[2]).resolve()
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8-sig'))
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
hashes={}
def bound(p,expected=None):
    p=Path(p).resolve();h=sha(p);assert expected is None or h==expected,str(p);hashes[str(p)]=h;return read(p)
gate=bound(gatepath);assert gate['status']=='PASS' and not gate['failures'] and not gate['skips'] and not gate['changedInputs']
data={}
for name in ['result.json','cadence-browser-result.json','cadence-browser-trace.json','browser-dom-snapshot.json']:
    p=folder/name;data[name]=bound(p,gate['artifactHashes'][str(p)])
priorpath=root/'artifacts/engine-product/N08/studio-engine-profile-prepared-5gWvUZ/capture-nuucts/native-cache-task-scopes-analysis.json'
prior=bound(priorpath)
callreceipt=bound(priorpath.parent/'native-call-task-attribution-analysis.json')
helperhashes={**callreceipt['hashes'],**prior['hashes']}
derived=Path(tempfile.mkdtemp(prefix='layout-invalidation-analysis-method-',dir=root/'artifacts/engine-product/N08'))
names=['analyze-cadence-window-v2.py','analyze-native-call-task-attribution.py','analyze-native-cache-task-scopes.py']
changes=[]
for index,name in enumerate(names):
    path=Path(next(p for p in helperhashes if p.endswith(name)))
    assert sha(path)==helperhashes[str(path)];hashes[str(path)]=sha(path)
    code=path.read_text(encoding='utf-8');edits=[]
    for a,b in [("scalar['frames']==128","scalar['frames']==64"),("scalar['marks'][1]['frames']==128","scalar['marks'][1]['frames']==64"),
                ('len(rafs)==128','len(rafs)==64'),("len(base['rafs'])==128","len(base['rafs'])==64"),('EXACT128RAF_WALL_SPAN_DIAGNOSTIC','EXACT64RAF_WALL_SPAN_DIAGNOSTIC')]:
        if a in code:
            assert code.count(a)==1;code=code.replace(a,b);edits.append([a,b])
    if index:
        code,n=re.subn(r'^helper=Path\([^\n]+\)',lambda _:f'helper=Path({str(derived/names[index-1])!r})',code,count=1,flags=re.M);assert n==1
    out=derived/name;out.write_text(code,encoding='utf-8');hashes[str(out)]=sha(out)
    changes.append(dict(source=str(path),sourceSha256=sha(path),generated=str(out),generatedSha256=sha(out),frameEdits=edits))
(derived/'derivation.json').write_text(json.dumps(changes,indent=2)+'\n');hashes[str(derived/'derivation.json')]=sha(derived/'derivation.json')
spec=importlib.util.spec_from_file_location('layout_cache_scopes',derived/names[-1]);cache=importlib.util.module_from_spec(spec);spec.loader.exec_module(cache)
raw,seal,trace,dom=[data[n]for n in ['result.json','cadence-browser-result.json','cadence-browser-trace.json','browser-dom-snapshot.json']]
base=cache.analyze(raw,seal,trace);parent=cache.calls.parent
marks=sorted([e for e in trace['traceEvents']if e.get('name')in ['n08-cadence-start','n08-cadence-end']],key=lambda e:e['ts'])
lo,hi=[e['ts']for e in marks];renderer=tuple(base['renderer']);waits=parent.union((r['start'],r['end'])for r in base['segments'])
def index_nodes(snapshot):
    strings=snapshot['strings'];nodes={}
    def string(i):
        assert isinstance(i,int)and -1<=i<len(strings)
        return ''if i==-1 else strings[i]
    for document in snapshot['documents']:
        n=document['nodes'];frame=string(document['frameId'])
        for i,id in enumerate(n['backendNodeId']):
            key=(frame,id);assert key not in nodes
            ancestors=[];j=i;seen=set()
            while j>=0 and len(ancestors)<7:
                assert j not in seen;seen.add(j)
                attrs=n['attributes'][j];assert len(attrs)%2==0
                ancestors.append(dict(name=string(n['nodeName'][j]),value=string(n['nodeValue'][j]),attributes={string(attrs[k]):string(attrs[k+1])for k in range(0,len(attrs),2)}))
                j=n['parentIndex'][j]
            nodes[key]=ancestors
    return nodes
def correlate(events,snapshot,thread,start,end,windows):
    nodes=index_nodes(snapshot)
    selected=[e for e in events if(e.get('pid'),e.get('tid'))==thread and start<=e.get('ts',-1)<=end]
    invalidations=[]
    for e in selected:
        if e.get('name')!='LayoutInvalidationTracking':continue
        d=e['args']['data'];assert d.get('frame') and isinstance(d.get('nodeId'),int)
        invalidations.append(dict(at=e['ts'],nodeId=d['nodeId'],frame=d['frame'],reason=d.get('reason'),stack=d.get('stackTrace',[]),ancestry=nodes.get((d['frame'],d['nodeId']))))
    assert invalidations,'no measured layout invalidations'
    layouts=[];last={}
    for e in sorted(selected,key=lambda e:e['ts']):
        if e.get('name')!='Layout':continue
        assert e['ph']=='X' and e['dur']>=0 and e['ts']+e['dur']<=end
        frame=e['args']['beginData']['frame'];a=e['ts'];b=a+e['dur'];lower=last.get(frame,start)
        pending=[i for i,r in enumerate(invalidations)if r['frame']==frame and lower<=r['at']<=a]
        callers=[p for p in selected if p.get('name')=='FunctionCall' and p.get('ph')=='X' and p['ts']<=a and p['ts']+p['dur']>=b]
        callers.sort(key=lambda e:e['dur'])
        layouts.append(dict(start=a,end=b,frame=frame,wallMs=e['dur']/1000,cacheWaitOverlapMs=parent.length(parent.clip(windows,a,b))/1000,
            invalidations=pending,caller=callers[0].get('args',{}).get('data')if callers else None,dirty=e['args']['beginData']))
        last[frame]=b
    assert layouts
    paints=[]
    for e in selected:
        if e.get('name')!='Paint':continue
        assert e['ph']=='X' and e['dur']>=0
        d=e['args']['data'];a=e['ts'];b=min(end,a+e['dur'])
        paints.append(dict(start=a,end=b,frame=d.get('frame'),nodeId=d.get('nodeId'),nodeName=d.get('nodeName'),
            ancestry=nodes.get((d.get('frame'),d.get('nodeId'))),wallMs=(b-a)/1000,cacheWaitOverlapMs=parent.length(parent.clip(windows,a,b))/1000))
    return invalidations,layouts,paints
invalidations,layouts,paints=correlate(trace['traceEvents'],dom,renderer,lo,hi,waits)
def intervals(rs):return parent.union((r['start'],r['end'])for r in rs)
groups={}
for label,rs in [('layout',layouts),('paint',paints),('layoutOrPaint',layouts+paints)]:
    union=intervals(rs);overlap=parent.union(v for a,b in union for v in parent.clip(waits,a,b))
    groups[label]=dict(events=len(rs),unionMs=parent.length(union)/1000,cacheWaitOverlapMs=parent.length(overlap)/1000)
controls=[]
for name in ['foreign-renderer-thread','missing-invalidations','negative-layout-duration','duplicate-backend-node']:
    events=copy.deepcopy(trace['traceEvents']);snapshot=copy.deepcopy(dom);thread=renderer
    if name=='foreign-renderer-thread':thread=(renderer[0],-1)
    if name=='missing-invalidations':events=[e for e in events if e.get('name')!='LayoutInvalidationTracking']
    if name=='negative-layout-duration':
        next(e for e in events if e.get('name')=='Layout'and(e.get('pid'),e.get('tid'))==renderer and lo<=e['ts']<=hi)['dur']=-1
    if name=='duplicate-backend-node':
        n=snapshot['documents'][0]['nodes'];n['backendNodeId'][1]=n['backendNodeId'][0]
    try:correlate(events,snapshot,thread,lo,hi,waits)
    except AssertionError:controls.append(name)
    else:raise AssertionError('accepted '+name)
for name in ['missing-marker','scalar-overflow','foreign-marker-thread']:
    s=copy.deepcopy(seal);t=copy.deepcopy(trace)
    if name=='missing-marker':t['traceEvents']=[e for e in t['traceEvents']if e.get('name')!='n08-cadence-start']
    if name=='scalar-overflow':s['scalar']['overflow']=1
    if name=='foreign-marker-thread':next(e for e in t['traceEvents']if e.get('name')=='n08-cadence-end')['tid']=-1
    try:parent.analyze(raw,s,t)
    except AssertionError:controls.append(name)
    else:raise AssertionError('accepted '+name)
nodes=index_nodes(dom);example=invalidations[0];assert ('foreign-frame',example['nodeId'])not in nodes;controls.append('foreign-frame-cannot-join-node-id')
try:bound(folder/'browser-dom-snapshot.json','0'*64)
except AssertionError:controls.append('wrong-source-hash')
else:raise AssertionError('accepted wrong hash')
for path in [Path(__file__).resolve(),root/'docs/development/contracts/N08-LAYOUT-INVALIDATION-SCOPES.json']:hashes[str(path)]=sha(path)
result=dict(identity='n08-layout-invalidation-scopes-analysis/1',status='LAYOUT_INVALIDATION_AND_WAIT_ASSOCIATIONS_MEASURED',productionChanged=False,qualification='NOT_RUN',
    windowMs=(hi-lo)/1000,renderer=renderer,groups=groups,invalidations=invalidations,layouts=layouts,paints=paints,
    missingNodes=sum(r['ancestry']is None for r in invalidations),layoutsWithoutRecordedInvalidation=sum(not r['invalidations']for r in layouts),
    cacheWaitUnion=base['cacheWaitUnion'],fenceAssociation={k:base[k]for k in ['completeFences','associatedFences','nativeTasks','excludedFences','boundaryClamps','unassociatedNativeTasks']},
    negativeControls=controls,limitations=['Preceding same-frame invalidations identify possible triggers, not unique causal CPU shares. Missing or boundary invalidations remain explicit.',
        'DOM snapshot is after trace; text values are later observations. Paint spans can nest; use union totals, never sum inclusive group costs.',
        '64RAF trace has scalar and stack instrumentation overhead. No ordinary input or performance qualification. Native CPU/driver self-time remains unavailable.'],hashes=hashes)
out=folder/'layout-invalidation-scopes-analysis.json'
with out.open('x',encoding='utf-8')as f:json.dump(result,f,ensure_ascii=False,indent=2);f.write('\n')
print(json.dumps(dict(path=str(out),windowMs=result['windowMs'],groups=groups,invalidations=len(invalidations),missing=result['missingNodes'],untriggered=result['layoutsWithoutRecordedInvalidation'],negativeControls=len(controls))))
