"""Validate every retry attempt, unknown interval, GPU result and preserved prior failure."""
import hashlib,json,sys,tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
OUT=Path(tempfile.mkdtemp(prefix='evidence-',dir=ROOT/'artifacts/engine-functional/r16-gpu-info-retry'))
bindings={}
def bind(p,h=None):
    p=ROOT/p
    with p.open('rb') as f: actual=hashlib.file_digest(f,'sha256').hexdigest()
    assert h is None or actual==h,str(p)
    bindings[str(p)]=actual
    return p
def read(p):return json.loads(bind(p).read_text(encoding='utf8'))
def gate(p,count):
    g=read(p);assert g['status']=='PASS' and len(g['cases'])==count
    assert not g['changedInputs'] and not g['skips'] and all(c['status']=='PASS' for c in g['cases'])
    for f,h in (g['hashes']|g['artifactHashes']).items():bind(f,h)
    return g
replay=gate(sys.argv[1],5);live=gate(sys.argv[2],3)
spec=read('docs/testing/R16-GPU-INFO-RETRY.json')
for p in spec['priorFailures']:
    prior=read(p);assert prior['status']=='FAIL' and [c['status'] for c in prior['cases']]==['PASS','FAIL','PASS']
raw=Path(live['cases'][0]['details']['receipt']).parent
process=read(raw/'process.json');assert process['exit']==0
rows=read(raw/'process-observations.json');samples=read(raw/'samples.json')
assert len(rows)==len(samples)>=31
attempts=0;gaps=[];measured=[];parents=set()
for i,(row,sample) in enumerate(zip(rows,samples)):
    assert row['observation']==sample['index']==i and row['label']=='sample-'+str(i)
    record=read(sample['path']);assert record['attempts']==row['attempts']
    assert 1<=len(row['attempts'])<=3
    for j,a in enumerate(row['attempts']):
        attempts+=1;assert a['attempt']==j and a['completedAt']>=a['startedAt']
        if j:assert a['startedAt']-row['attempts'][j-1]['completedAt']>=15
        assert a['args'][:3]==['-X','utf8',str(ROOT/'scripts/engine/owned-process-command-lines.py')]
        assert a['args'][3]==str(process['pid'])
        if i:assert a['args'][4]==process['birth']
        o=json.loads(a['stdout']);assert o['rootPid']==process['pid']
        for p in o['processes']:
            cmd=p.get('diagnosticCommandLine',{})
            if p['status']=='MEASURED' and cmd.get('status')=='MEASURED':
                assert not all(flag in cmd['value'] for flag in ['--type=gpu-process','--disable-gpu-sandbox','--use-gl=disabled'])
        if j<len(row['attempts'])-1:
            assert a['error'] and a['exit']!=0 and o['status']=='NOT_RUN'
            gaps.append({'observation':i,'attempt':j,'startedAt':a['startedAt'],'completedAt':a['completedAt'],'raw':sample['path'],'unmeasured':o})
        else:
            assert not a['error'] and a['exit']==0 and not a['stderr']
            assert o['status']=='MEASURED' and not o['uncertainAncestry'] and o['rootBirth']==process['birth']
            assert o['rssBytes']==sum(p['rssBytes'] for p in o['processes'])
            ids={p['pid']:p for p in o['processes']}
            for p in ids.values():
                assert p['status']=='MEASURED' and p['diagnosticCommandLine']['status']=='MEASURED'
                assert p['snapshotBirth']==p['birthFileTime100ns']
                if p['pid']!=process['pid']:assert int(p['birthFileTime100ns'])>=int(ids[p['parent']]['birthFileTime100ns'])
            if sample['requestedMs']>=112000:
                assert len([p for p in ids.values() if '--type=gpu-process' in p['diagnosticCommandLine']['value']])==1
            measured.append(o)
late=[s for s in samples if s['requestedMs']>=112000]
assert len(late)>=30 and late[0]['requestedMs']<113000 and late[-1]['completedMs']>=135000
result=read(raw/'result.json');assert result['status']=='PASS' and result['uptime']>=140
baseline=read(spec['baselineGate']);br=read(baseline['cases'][0]['details']['receipt'])
assert result['gpuFeatures']==br['gpuFeatures']
work=read(raw/'gpu-work.json');assert [g['kind'] for g in work['gl']]==['webgl','webgl2']
assert all(g['error']==0 and g['pixel']==[255,0,0,255] and 'NVIDIA' in g['renderer'] for g in work['gl'])
assert work['webgpu']['value']==123456789 and work['webgpu']['errors']==[]
driver=bind('scripts/engine/check-r16-gpu-info-retry.ts').read_text(encoding='utf8')
assert "ownedProcessObserverSource(reader)+'return {tree,processObservations};'" in driver
assert "any-attempt" in driver
bind(__file__)
r={'identity':'r16-gpu-info-retry-evidence/1','status':'PASS','replay':sys.argv[1],'live':sys.argv[2],'scheduledObservations':len(rows),'totalAttempts':attempts,'failedAttempts':gaps,'featureParity':True,'gpuWork':work,'root':{'pid':process['pid'],'birth':process['birth']},'qualification':'NOT_RUN','limits':'Every bounded observation completes; all failed attempts remain unknown intervals and any positive helper would fail. This is sampled evidence, not continuous absence proof or memory qualification. Prior single-attempt gates remain FAIL.','hashes':bindings}
(OUT/'result.json').write_text(json.dumps(r,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps({'status':'PASS','path':str(OUT/'result.json'),'observations':len(rows),'attempts':attempts,'failedAttempts':len(gaps)}))
