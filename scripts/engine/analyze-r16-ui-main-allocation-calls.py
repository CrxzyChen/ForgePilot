"""Describe already captured callsites; never reinterpret the frozen pair decision."""
import collections,hashlib,json,sys
from pathlib import Path
base=Path(sys.argv[1]).resolve()
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))
analysis=read(base/'analysis.json');assert analysis['status']=='PASS'
hashes={str(base/'analysis.json'):sha(base/'analysis.json'),str(Path(__file__).resolve()):sha(Path(__file__))}
owners={a:collections.defaultdict(float) for a in ['B','C']};calls={a:collections.defaultdict(float) for a in ['B','C']}
for row in analysis['matrix']['rows']:
    arm=row['arm'];ticks=row['sampledTicks']
    for item in row['owners']:owners[arm][item['source']]+=item['bytes']/ticks/3
    path=Path(row['out'])/'classified-nodes.json';hashes[str(path)]=sha(path);nodes=read(path)
    assert nodes['total']==row['sampleBytes'] and nodes['unknownSamples']==0
    for n in nodes['rows']:
        loc=n['location']['source']
        if not loc or not n['sampleBytes']:continue
        parents=tuple((p['generated']['functionName'],p['source']['path'],p['source']['line']) for p in n['parents'] if p['source'])[-6:]
        key=(loc['path'],n['location']['generated']['functionName'],loc['line'],parents)
        calls[arm][key]+=n['sampleBytes']/ticks/3
totals={a:sum(owners[a].values()) for a in ['B','C']}
nearest=[dict(source=p,baselineMeanBytesPerTick=owners['B'][p],candidateMeanBytesPerTick=owners['C'][p],candidatePercent=100*owners['C'][p]/totals['C']) for p in set(owners['B'])|set(owners['C'])]
nearest.sort(key=lambda r:-r['candidateMeanBytesPerTick'])
top=[]
for key,bytes_per_tick in sorted(calls['C'].items(),key=lambda r:-r[1])[:40]:
    path,fn,line,parents=key
    top.append(dict(source=path,function=fn,line=line,candidateMeanBytesPerTick=bytes_per_tick,baselineSameLocationMeanBytesPerTick=calls['B'].get(key),parents=[dict(function=f,source=p,line=l) for f,p,l in parents]))
ui_calls=[dict(source=k[0],function=k[1],line=k[2],candidateMeanBytesPerTick=v,parents=[dict(function=f,source=p,line=l) for f,p,l in k[3]]) for k,v in sorted(calls['C'].items(),key=lambda r:-r[1]) if k[0].endswith('native-ui-publication-v2.ts')][:15]
result=dict(identity='r16-current-main-captured-allocation-calls/1',status='PASS_DESCRIPTIVE_EXISTING_PROFILES_ONLY',primaryPairDecision=analysis['decision'],nearestMappedOwners=nearest,largestMappedCandidateCallsites=top,validatorCallsites=ui_calls,meanSampleBytesPerTick=totals,hashes=hashes,newActors=0,productChanged=False,qualification='NOT_RUN',memoryLeakRootCause='UNRESOLVED',limits='Descriptive mean source/callsite grouping of all three existing candidate parents, not the frozen primary median or a new acceptance metric. Source lines differ across versions, so matching-location baseline values are incomplete. Cumulative sampling does not identify retained objects, native roots or RSS causality.')
(base/'calls-analysis.json').write_text(json.dumps(result,indent=2)+'\n',encoding='utf8')
print(json.dumps({**result,'nearestMappedOwners':nearest[:12],'largestMappedCandidateCallsites':top[:6],'validatorCallsites':ui_calls[:5],'hashes':len(hashes)}))
