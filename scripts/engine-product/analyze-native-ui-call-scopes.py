"""Identify UI-owned IPC callback scopes, preserving unobserved native residuals."""
from pathlib import Path
import collections,copy,hashlib,importlib.util,json,sys
root=Path.cwd();folder=Path(sys.argv[1]).resolve()
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8-sig'))
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
# Reuse the already verified128-frame derivation without running its file writers.
prior=root/'artifacts/engine-product/N08/studio-engine-profile-prepared-5gWvUZ/capture-nuucts/native-cache-task-scopes-analysis.json'
receipt=read(prior);hashes={str(prior):sha(prior)}
for p,h in receipt['hashes'].items():assert sha(p)==h,p;hashes[p]=h
helper=Path(next(p for p in receipt['hashes']if p.endswith('analyze-native-cache-task-scopes.py')))
spec=importlib.util.spec_from_file_location('cache_scopes',helper)
cache=importlib.util.module_from_spec(spec);spec.loader.exec_module(cache)
calls=cache.calls;parent=calls.parent
raw=read(folder/'result.json');seal=read(folder/'cadence-browser-result.json');trace=read(folder/'cadence-browser-trace.json')
base=cache.analyze(raw,seal,trace)

def scopes(seal):
    assert seal['scalar']['overflow']==0
    rows=seal['scalar']['rows']
    assert all(a[1]<=b[1]for a,b in zip(rows,rows[1:]))
    groups=collections.defaultdict(list)
    for i,r in enumerate(rows):
        if r[0]in ['native-ui','native-ui-build','native-ui-glyph','native-ui-color']:groups[(r[0],r[2])].append((i,r))
    ui=[];nested=[]
    for(key,id),rs in groups.items():
        expected=[0,1,2,3]if key=='native-ui'else[0,1]
        assert [r[3]for i,r in rs]==expected,(key,id)
        value=dict(kind=key,id=id,startIndex=rs[0][0],endIndex=rs[-1][0],start=rs[0][1][1],end=rs[-1][1][1])
        if key=='native-ui':value['receiverEnd']=rs[1][1][1];value['surfaceEnd']=rs[2][1][1];ui.append(value)
        else:nested.append(value)
    assert len(ui)>=20
    assert all(any(r['kind']==k for r in nested)for k in ['native-ui-build','native-ui-glyph','native-ui-color'])
    for r in nested:
        owners=[u for u in ui if u['startIndex']<r['startIndex']<r['endIndex']<u['endIndex']]
        assert len(owners)==1
        r['owner']=owners[0]['id']
        if r['kind']in ['native-ui-glyph','native-ui-color']:
            builds=[b for b in nested if b['kind']=='native-ui-build'and b['startIndex']<r['startIndex']<r['endIndex']<b['endIndex']]
            assert len(builds)==1
    return ui,nested

ui,nested=scopes(seal)
marks=sorted([e for e in trace['traceEvents']if e.get('name')in ['n08-cadence-start','n08-cadence-end']],key=lambda e:e['ts'])
offset=marks[0]['ts']-seal['scalar']['marks'][0]['at']*1000
lo,hi=[e['ts']for e in marks]
spans=[e for e in trace['traceEvents']if(e.get('pid'),e.get('tid'))==tuple(base['renderer'])and e.get('ph')=='X'and e.get('dur',0)>0 and e['ts']<hi and e['ts']+e['dur']>lo]
windows=parent.union((r['start'],r['end'])for r in base['segments'])
groups={
    'listener':[(r['start'],r['end'])for r in ui],
    'receiver':[(r['start'],r['receiverEnd'])for r in ui],
    'surface':[(r['receiverEnd'],r['surfaceEnd'])for r in ui],
    **{kind:[(r['start'],r['end'])for r in nested if r['kind']==kind]for kind in ['native-ui-build','native-ui-glyph','native-ui-color']},
}
metrics={}
for name,rs in groups.items():
    intervals=parent.union((a*1000+offset,b*1000+offset)for a,b in rs)
    overlaps=[v for a,b in intervals for v in parent.clip(windows,a,b)]
    metrics[name]=dict(wall=parent.stats(b-a for a,b in rs),total= calls.partition(intervals,spans),cacheOverlap=calls.partition(overlaps,spans))
assert metrics['surface']['total']['totalMs']<=metrics['listener']['total']['totalMs']+.000001
assert metrics['native-ui-build']['total']['totalMs']<=metrics['surface']['total']['totalMs']+.000001
assert metrics['native-ui-color']['total']['totalMs']+metrics['native-ui-glyph']['total']['totalMs']<=metrics['native-ui-build']['total']['totalMs']+.000001
unnamed=[e for e in spans if e['name']=='FunctionCall'and not e.get('args',{}).get('data')]
joins=[];unjoined=[]
for u in ui:
    a,b=u['start']*1000+offset,u['end']*1000+offset
    matches=[e for e in unnamed if e['ts']-110<=a<=b<=e['ts']+e['dur']+110]
    if len(matches)!=1:unjoined.append(dict(ui=u['id'],matches=len(matches)));continue
    e=matches[0]
    parents=[p for p in spans if p['name']=='Receive mojo message'and p['ts']<=e['ts']and p['ts']+p['dur']>=e['ts']+e['dur']]
    assert len(parents)==1
    tag=parents[0].get('args',{}).get('chrome_mojo_event_info',{}).get('mojo_interface_tag')
    assert tag=='electron.mojom.ElectronRenderer'
    joins.append(dict(ui=u['id'],functionStart=e['ts'],functionWallMs=e['dur']/1000,interface=tag))
assert len(joins)>=20 and len({r['functionStart']for r in joins})==len(joins)
controls=[]
for name in ['missing-ui-start','duplicate-ui-stage','wrong-ui-order','foreign-child-id','child-outside-owner','backwards-clock','overflow']:
    s=copy.deepcopy(seal);rows=s['scalar']['rows']
    at=next(i for i,r in enumerate(rows)if r[0]=='native-ui'and r[3]==0)
    child=next(i for i,r in enumerate(rows)if r[0]=='native-ui-build'and r[3]==0)
    if name=='missing-ui-start':rows.pop(at)
    if name=='duplicate-ui-stage':rows.insert(at,copy.deepcopy(rows[at]))
    if name=='wrong-ui-order':rows[at][3]=9
    if name=='foreign-child-id':rows[child][2]=-1
    if name=='child-outside-owner':
        changed=rows.pop(child);rows.insert(at,changed)
    if name=='backwards-clock':rows[child][1]=rows[0][1]-1
    if name=='overflow':s['scalar']['overflow']=1
    try:scopes(s)
    except AssertionError:controls.append(name)
    else:raise AssertionError(name)
for name in ['foreign-mark-thread','offset-drift']:
    t=copy.deepcopy(trace)
    e=next(e for e in t['traceEvents']if e.get('name')=='n08-cadence-end')
    if name=='foreign-mark-thread':e['tid']+=1
    else:e['ts']+=100
    try:parent.analyze(raw,seal,t)
    except AssertionError:controls.append(name)
    else:raise AssertionError(name)
for p in [Path(__file__).resolve(),root/'docs/development/contracts/N08-NATIVE-UI-CALL-SCOPES.json']+[folder/n for n in ['result.json','cadence-browser-result.json','cadence-browser-trace.json']]:
    hashes[str(p)]=sha(p)
result=dict(status='NATIVE_UI_IPC_CALLBACK_SCOPES_MEASURED',productionChanged=False,qualification='NOT_RUN',windowMs=(hi-lo)/1000,
    uiCalls=len(ui),nestedCalls=len(nested),unnamedCallbacks=len(unnamed),uniqueUIJoins=len(joins),unjoined=unjoined,joins=joins,
    metrics=metrics,cacheWaitUnion=base['cacheWaitUnion'],fenceAssociation={k:base[k]for k in ['completeFences','associatedFences','nativeTasks','unassociatedNativeTasks','excludedFences','boundaryClamps']},
    negativeControls=controls,normalRetirements=raw['retirement'],limitations=[
        'Original128RAF warmup-prefix diagnostic and new scalar observer; no ordinary input or steady-state qualification.',
        'Unique temporal containment plus Electron interface is evidence of this measured UI callback, not arbitrary IPC channel decoding.',
        'Nested listener/surface/build/glyph/color scopes overlap; never sum them. Quantized zero is not zero work.',
        'Scope wall includes unobserved native work, instrumentation and preemption. No threadCPU or GPUhardware inference.',
        '110us association tolerance is explicit. Unmatched callbacks remain visible.'],hashes=hashes)
out=folder/'native-ui-call-scopes-analysis.json'
with out.open('x',encoding='utf-8')as f:json.dump(result,f,indent=2);f.write('\n')
print(json.dumps({k:v for k,v in result.items()if k not in ['hashes','joins']}))
