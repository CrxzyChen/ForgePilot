"""Conservatively align main V8 samples with retained playback pulse gaps."""
import hashlib
import json
import math
import pathlib
import sys

load=lambda p:json.loads(pathlib.Path(p).read_text(encoding='utf8'))
sha=lambda p:hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()
folder=pathlib.Path(sys.argv[1]).resolve()
raw=load(folder/'result.json');profile=load(folder/'main-cpu.json')
analysis=load(folder/'main-cpu-analysis.json');trace=load(folder/'schedule-timeline.json')
assert raw['status']=='PASS' and raw['profileRuntime']['status']=='paused'
assert len(profile['samples'])==len(profile['timeDeltas'])==10079
assert all(isinstance(d,(int,float)) and math.isfinite(d) and d>=0 for d in profile['timeDeltas'])
assert raw['mainProfilerClockBefore']['origin']==raw['mainProfilerClockAfter']['origin']==trace['timeOrigin']
lower,upper=raw['mainProfilerClockBefore']['now'],raw['mainProfilerClockAfter']['now']
assert lower<=upper
hashes={}
def include(p,expected=None):
    h=sha(p);assert expected is None or h==expected,p
    hashes[str(p)]=h
for p,h in analysis['bindings'].items():include(p,h)
source=pathlib.Path('studio/presentation/native-render-bridge.ts').resolve()
line=next(i+1 for i,v in enumerate(source.read_text(encoding='utf8').splitlines()) if v.startswith('function freezeTransferred<T>'))
nodes={n['id']:n for n in analysis['nodes']}
ids={n['id'] for n in nodes.values() if n.get('mapped') and n['mapped']['source'].replace('\\','/').endswith('/studio/presentation/native-render-bridge.ts') and n['mapped']['line']==line}
assert ids
intervals=[(r[2],r[3]) for r in trace['rows'] if r[1]==16]
ranges=[(lower,upper)];elapsed=0;samples=[];anchors=[]
for i,delta in enumerate(profile['timeDeltas']):
    start=elapsed;elapsed+=delta/1000;node=profile['samples'][i]
    samples.append(dict(id=node,start=start,end=elapsed,weightUs=delta))
    if node not in ids:continue
    possible=[(start-elapsed,end-elapsed) for start,end in intervals]
    ranges=[(max(a,c),min(b,d)) for a,b in ranges for c,d in possible if max(a,c)<=min(b,d)]
    assert ranges,'SOURCE_BOUND_ALIGNMENT_CONTRADICTION'
    anchors.append(dict(sample=i,relativeMs=elapsed,node=node))
assert len(ranges)==1 and len(anchors)>=10
inferred_lower,inferred_upper=ranges[0]
permits=[r for r in trace['rows'] if r[1]==1]
active=[min(r[2] for r in permits),max(r[3] for r in permits)]
def contained(start,end,low,high):
    counts={}
    for sample in samples:
        if low+sample['start']<start or high+sample['end']>end:continue
        n=nodes[sample['id']];row=counts.setdefault(n['id'],dict(node=n['id'],frame=n['frame'],mapped=n['mapped'],samples=0,weightUs=0))
        row['samples']+=1;row['weightUs']+=sample['weightUs']
    return sorted(counts.values(),key=lambda r:r['weightUs'],reverse=True)
gaps=[]
for row in trace['rows']:
    if row[1]!=6 or row[2]<active[0] or row[3]>active[1]:continue
    original=contained(row[2],row[3],lower,upper)
    inferred=contained(row[2],row[3],inferred_lower,inferred_upper)
    gaps.append(dict(startMs=row[2],endMs=row[3],wallMs=row[3]-row[2],originalBracketSamples=sum(n['samples'] for n in original),
        inferredContainedSamples=sum(n['samples'] for n in inferred),nodes=inferred,
        overlappingRequests=[dict(tick=r[4],startMs=r[2],endMs=r[3]) for r in trace['rows'] if r[1]==13 and r[2]<row[3] and r[3]>row[2]]))
assert gaps
for p in [__file__,source,folder/'result.json',folder/'main-cpu.json',folder/'main-cpu-analysis.json',folder/'schedule-timeline.json',
          'docs/development/contracts/N08-LAYOUT-MAIN-PROFILE.json','scripts/engine-product/refine-send-profile-clock.py']:
    include(p)
result=dict(identity='n08-layout-main-pulse-attribution/1',status='SOURCE_BOUND_ALIGNMENT_INFERENCE',qualification='NOT_RUN',
    overload=raw['profileRuntime']['hostScheduleOverload'],profileSamples=len(samples),active=active,
    clock=dict(originalBracket=[lower,upper],inferredBracket=[inferred_lower,inferred_upper],uncertaintyMs=inferred_upper-inferred_lower,anchors=len(anchors)),
    anchor=dict(function='freezeTransferred',source=str(source),line=line,method='Reuse the existing source-bound profile clock inference. This private recursive function is reached through the installed transfer decoder inside measured main-render-accept intervals. Intersect all anchor sample endpoint offsets with their recorded interval union; reject empty, ambiguous or insufficient anchors.'),
    gaps=gaps,hashes=hashes,limitations=['The54.3359ms original inspector bracket contains no complete sample interval inside shorter playback gaps. Refined alignment is a source-bound inference, not a measured OS clock.',
        'Only complete sample intervals including remaining offset uncertainty are included. Sample labels and weights are not exact CPU durations or unique native/OS/GC attribution.',
        'Whole-profile percentages are dominated by pause after overload and must not describe playback CPU. This capture includes profiler and bounded timeline instrumentation.',
        'Original sender-gap analyzer rejected its exact prepare-end/post-start assumption on the current compound trace. Its valid source-map attribution is reused; the rejection remains preserved.'])
path=folder/'main-pulse-attribution.json'
with path.open('x',encoding='utf8') as stream:json.dump(result,stream,indent=2)
print(json.dumps(dict(path=str(path),clock=result['clock'],gaps=gaps),ensure_ascii=True))
