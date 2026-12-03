"""Record measured candidate evidence without accepting the pending replacement fence."""
import hashlib
import json
from pathlib import Path

root=Path(__file__).resolve().parents[2]
base=root/'artifacts/engine-product/N08/host-services-verification-kpnxmm4f'
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
relative=lambda p:Path(p).relative_to(root).as_posix()
binding=read(base/'after/build-binding.json')
assert sha(binding['executable'])==binding['executableSha256']
for path,expected in binding['sourceHashes'].items():
    archived=base/'after/sources'/Path(path).relative_to(root)
    assert sha(archived)==expected,path
ordinary=read(base/'tick-preparation-review.json')
assert ordinary['status']=='PASS_ORDINARY_CANDIDATE_VALIDATION_NOT_FULL_QUALIFICATION'
assert ordinary['totalInputSamples']==1440
assert sum(len(row['cases']) for row in ordinary['lifecycleCoverage'])==32
audio=read(base/'independent-audio/result.json')
assert audio['status']=='PASS_ORDINARY_AUDIO_LIFECYCLE_NOT_LISTENING'
assert len(audio['cases'])==2 and not audio['failures'] and not audio['skips']
collection=read(ordinary['collection']['path'])
joined=read(next(s['stdout'] for s in collection['steps'] if s['name']=='studio-frame-join'))
studio=read(joined['path'])
rows=[json.loads(l) for l in (base/'after/window/stderr.txt').read_text(encoding='utf8').splitlines() if l.startswith('{')]
player=next(row['details'] for row in rows if row.get('stage')=='window-loop-ended')
direct={host:value['hostDispatchFinal']['audioLane'] for host,value in [('player',player),('studio',studio)]}
for lane in direct.values():
    assert lane['delivered']==lane['pending']==0
    d=lane['direct'];assert d['published']==d['consumed']+d['cancelled'] and d['consumed']>=4200
    assert d['closed'] and d['pending']==d['retainedBytes']==0 and not d['inFlight'] and d['failure'] is None
loops={}
paths=[base/'after/build-binding.json',base/'tick-preparation-review.json',base/'independent-audio/result.json']
for mode,name in [('mixed','host-loop-mixed-gkpvtn9l'),('ui','host-loop-ui-kz1cuz42')]:
    path=root/'artifacts/engine-product/N08'/name/'result.json';data=read(path)
    assert data['status']=='MEASURED_NOT_QUALIFIED' and data['mode']==mode
    assert Path(data['build'])==base/'after/build-binding.json'
    assert sha(data['trace']['path'])==data['trace']['sha256']
    if mode=='ui':assert data['uiJourney']['status']=='PASS' and len(data['uiJourney']['actions'])==20
    loops[mode]={key:data[key] for key in ['callbacks','dispatchLatency','longCallbacks','probeAccounting']};paths.append(path)
report=dict(identity='direct-audio-candidate-observation/1',status='MEASURED_REPLACEMENT_FENCE_PENDING',
    build=relative(base/'after/build-binding.json'),sourceVerification='Archived source snapshot; subsequent regression-test edits are not this measured binary.',
    direct=direct,frames=ordinary['frames'],inputs=ordinary['inputs'],totalInputSamples=1440,
    lifecycleCases=32,audioCases=12,eventLoop=loops,originalFailure=ordinary['originalFailure'],
    pendingContract='docs/development/contracts/N08-AUDIO-REPLACEMENT-PLAYBACK-FENCE.json',
    qualification=ordinary['qualification'],listening='OWNER_DEFERRED',
    evidence=[dict(path=relative(p),sha256=sha(p)) for p in paths])
destination=base/'direct-audio-owner-candidate.json';assert not destination.exists()
destination.write_text(json.dumps(report,indent=2)+'\n',encoding='utf8')
path=root/'docs/development/ENGINE-PLAN.json';plan=read(path)
implementation=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')['implementation']
service=implementation['serviceAutonomy'];service['audioCandidate']=dict(path=relative(destination),sha256=sha(destination),status=report['status'])
stage=next(s for s in service['stages'] if s['id']=='audio-direct')
stage['status']='IMPLEMENTED_CANDIDATE_REPLACEMENT_FENCE_PENDING'
stage['evidence']=relative(destination)
service['verification']['audio']='ORDINARY_CANDIDATE_PASS_FENCE_REGRESSION_PENDING'
service['verification']['ordinaryPlayerStudio']='MEASURED_CANDIDATE_ONLY'
service['verification']['inputAndLifecycle']='1440_INPUT_AND_32_LIFECYCLE_CASES_PASS_CANDIDATE_ONLY'
path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(path=relative(destination),status=report['status'])))
