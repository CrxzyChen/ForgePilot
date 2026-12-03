"""Infer the profile clock offset from a uniquely instrumented private function.

This is a source-bound alignment inference, not an additional clock measurement.
"""
import hashlib
import json
import pathlib

root=pathlib.Path.cwd()
folder=root/'artifacts/engine-product/N08/studio-engine-profile-prepared-P1sum4/capture-M7OECo'
load=lambda p:json.loads(pathlib.Path(p).read_text(encoding='utf8'))
sha=lambda p:hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()
raw=load(folder/'result.json')
profile=load(folder/'main-cpu.json')
analysis=load(folder/'main-cpu-analysis.json')
sender=load(folder/'send-main-analysis.json')
trace=load(folder/'schedule-timeline.json')
source=root/'studio/presentation/native-render-bridge.ts'
lines=source.read_text(encoding='utf8').splitlines()
line=next(i+1 for i,v in enumerate(lines) if v.startswith('function freezeTransferred<T>'))
nodes={n['id']:n for n in analysis['nodes']}
ids={n['id'] for n in nodes.values() if n.get('mapped') and n['mapped']['source'].replace('\\','/').endswith('/studio/presentation/native-render-bridge.ts') and n['mapped']['line']==line}
assert ids
intervals=[(r[2],r[3]) for r in trace['rows'] if r[1]==16]
ranges=[(raw['mainProfilerClockBefore']['now'],raw['mainProfilerClockAfter']['now'])]
elapsed=0
samples=[]
anchors=[]
for i,delta in enumerate(profile['timeDeltas']):
    start=elapsed
    elapsed+=delta/1000
    node=profile['samples'][i]
    samples.append(dict(id=node,start=start,end=elapsed,weightUs=delta))
    if node not in ids:continue
    possible=[(start-elapsed,end-elapsed) for start,end in intervals]
    ranges=[(max(a,c),min(b,d)) for a,b in ranges for c,d in possible if max(a,c)<=min(b,d)]
    assert ranges,'SOURCE_BOUND_ALIGNMENT_CONTRADICTION'
    anchors.append(dict(sample=i,relativeMs=elapsed,node=node))
assert len(ranges)==1 and len(anchors)>=10
lower,upper=ranges[0]
gaps=[]
for gap in sender['longestGaps']:
    counts={}
    for sample in samples:
        if lower+sample['start']<gap['postEndMs'] or upper+sample['end']>gap['receiveStartMs']:continue
        node=nodes[sample['id']]
        key=str(sample['id'])
        count=counts.setdefault(key,dict(node=sample['id'],frame=node['frame'],mapped=node['mapped'],samples=0,weightUs=0))
        count['samples']+=1
        count['weightUs']+=sample['weightUs']
    gaps.append(dict(tick=gap['tick'],gapMs=gap['remainingGapMs'],postEndMs=gap['postEndMs'],receiveStartMs=gap['receiveStartMs'],containedSamples=sum(c['samples'] for c in counts.values()),nodes=sorted(counts.values(),key=lambda n:n['weightUs'],reverse=True)))
report=dict(identity='n08-source-bound-profile-clock-inference/1',status='INFERRED_ALIGNMENT_NOT_OS_ATTRIBUTION',function='freezeTransferred',source=str(source),line=line,anchors=anchors,initialOffsetRange=[raw['mainProfilerClockBefore']['now'],raw['mainProfilerClockAfter']['now']],inferredOffsetRange=[lower,upper],uncertaintyMs=upper-lower,gaps=gaps,method='For every sample at the uniquely source-mapped freezeTransferred function entry, intersect possible profile offset with the union of all recorded main-render-accept intervals. This private function is called only synchronously inside the measured installed NativeRenderDecoder.apply path in this capture. Empty or ambiguous intersection rejects the inference. Use complete sample interval plus remaining offset uncertainty for gap inclusion.',limitations=['This is an inference from source and sampled call stacks, not an independent hardware clock calibration. V8 idle labels do not distinguish OS scheduling from native Electron/message-pump activity.','Do not assign wall-time gaps to a unique platform cause or claim ordinary performance qualification. Whole-profile percentages are dominated by runtime pause after overload; gap-specific samples are reported separately.'],hashes={str(p):sha(p) for p in [source,folder/'result.json',folder/'main-cpu.json',folder/'main-cpu-analysis.json',folder/'send-main-analysis.json',folder/'schedule-timeline.json',pathlib.Path(__file__)]})
out=folder/'send-main-clock-inference.json'
assert not out.exists()
out.write_text(json.dumps(report,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(path=str(out),anchors=len(anchors),range=[lower,upper],gaps=gaps[:2])))
