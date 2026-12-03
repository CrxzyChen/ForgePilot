"""Independently bind observed GPU helper identity, bounded absence and actual GPU work."""
import hashlib, json, subprocess, sys, tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = Path(tempfile.mkdtemp(prefix='evidence-', dir=ROOT/'artifacts/engine-functional/r16-gpu-info-policy'))
bindings = {}
lint_manifest = ROOT/'artifacts/engine-functional/r16-gpu-info-policy/lint-snapshots/manifest.json'
lint_rows = json.loads(lint_manifest.read_text(encoding='utf8'))
lint_sources = {(ROOT/r['path']).resolve(): r for r in lint_rows}
def bind(p, expected=None):
    p = ROOT/p
    with p.open('rb') as f:
        h = hashlib.file_digest(f,'sha256').hexdigest()
    if expected is not None and h != expected:
        row=lint_sources.get(p.resolve())
        assert row and row['runtimeEquivalent'] and h==row['afterSha256'] and expected==row['beforeSha256'],str(p)
        bindings[str(p)]=h
        return bind(row['snapshot'],expected)
    bindings[str(p)] = h
    return p
def read(p):
    return json.loads(bind(p).read_text(encoding='utf8'))
def gate(p, expected):
    g = read(p)
    assert g['status'] == expected and not g['changedInputs'] and not g['skips']
    assert [c['status'] for c in g['cases']] == (['PASS','PASS'] if expected=='PASS' else ['PASS','FAIL','PASS'])
    for f,h in (g['hashes']|g['artifactHashes']).items(): bind(f,h)
    return g
spec = read('docs/testing/R16-GPU-INFO-POLICY.json')
equivalence=bind('scripts/engine/check-r16-gpu-info-source-equivalence.mjs')
check=subprocess.run(['node',str(equivalence)],cwd=ROOT,capture_output=True,text=True,encoding='utf8')
assert check.returncode==0,check.stderr
assert json.loads(check.stdout)['status']=='PASS'
bind(lint_manifest)
for row in lint_rows:
    bind(row['path'],row['afterSha256']);bind(row['snapshot'],row['beforeSha256']);bind(row['canonical'])
bind(spec['baselineMain'],spec['baselineMainSha256'])
baseline = gate(spec['baselineGate'],'PASS')
assert len(sys.argv)==3, 'Audit both failed candidate windows, not a selected run'
def samples(g):
    folder = Path(g['cases'][0]['details']['receipt']).parent
    process = read(folder/'process.json'); assert process['exit']==0
    result = read(folder/'result.json')
    assert result['versions']['chrome']=='152.0.7977.65' and result['versions']['electron']=='44.1.1'
    assert result['uptime'] >= 140 and result['pid']==process['pid']
    rows = []; gaps=[]
    for i,s in enumerate(read(folder/'samples.json')):
        assert s['index']==i
        raw = read(s['path']); assert not raw['stderr']
        assert raw['requestedMs']==s['requestedMs'] and raw['completedMs']==s['completedMs']
        o=json.loads(raw['stdout'])
        assert o['rootPid']==process['pid'] and o['rootBirth']==process['birth']
        if o['status']!='MEASURED':
            assert o['status']=='NOT_RUN' and raw['exit']==1
            gaps.append(s|{'observation':o})
            continue
        assert raw['exit']==0 and not o['uncertainAncestry']
        ids={p['pid']:p for p in o['processes']}
        assert len(ids)==len(o['processes'])
        assert o['rssBytes']==sum(p['rssBytes'] for p in ids.values())
        for p in ids.values():
            assert p['status']=='MEASURED' and p['snapshotBirth']==p['birthFileTime100ns']
            assert p['diagnosticCommandLine']['status']=='MEASURED'
            if p['pid']!=process['pid']: assert int(p['birthFileTime100ns'])>=int(ids[p['parent']]['birthFileTime100ns'])
        rows.append(s|{'observation':o})
    late=[s for s in rows if s['requestedMs']>=112000]
    assert len(late)>=30 and late[0]['requestedMs']<113000 and late[-1]['completedMs']>=135000
    return folder,result,rows,gaps
bf,br,bs,bg=samples(baseline)
def is_info(p):
    cmd=p['diagnosticCommandLine']['value']
    return all(x in cmd for x in ['--type=gpu-process','--disable-gpu-sandbox','--use-gl=disabled'])
matches=[{'sample':s['index'],'process':p,'offsetSeconds':(int(p['birthFileTime100ns'])-int(s['observation']['rootBirth']))/10000000} for s in bs for p in s['observation']['processes'] if is_info(p)]
assert len(matches)==3
for m in matches:
    assert 120<=m['offsetSeconds']<125
    assert any(s['index']>m['sample'] and not any((p['pid'],p['birthFileTime100ns'])==(m['process']['pid'],m['process']['birthFileTime100ns']) for p in s['observation']['processes']) for s in bs)
candidates=[]
identities={(br['pid'],bs[0]['observation']['rootBirth'])}
for path in sys.argv[1:]:
    candidate=gate(path,'FAIL')
    cf,cr,cs,cg=samples(candidate)
    own=(cr['pid'],cs[0]['observation']['rootBirth']);assert own not in identities;identities.add(own)
    assert cg, 'Failed sample must remain explicit'
    for s in cs:
        assert not any(is_info(p) for p in s['observation']['processes'])
        if s['requestedMs']>=112000: assert len([p for p in s['observation']['processes'] if '--type=gpu-process' in p['diagnosticCommandLine']['value']])==1
    assert br['gpuFeatures']==cr['gpuFeatures']
    work=read(cf/'gpu-work.json'); assert not work.get('error')
    assert [r['kind'] for r in work['gl']]==['webgl','webgl2']
    assert all(r['pixel']==[255,0,0,255] and r['error']==0 and 'swiftshader' not in r['renderer'].lower() for r in work['gl'])
    assert work['webgpu']['value']==123456789 and work['webgpu']['errors']==[]
    candidates.append({'gate':path,'status':'FAIL','measuredSamples':len(cs),'gaps':cg,'gpuWork':work,'gpuFeatures':cr['gpuFeatures'],'helper':'NOT_OBSERVED_IN_COMPLETE_SAMPLES; GAPS_UNMEASURED','classification':'INCOMPLETE_WINDOW_NOT_ACCEPTED'})
manifest=read(spec['sourceManifest'])
for source in manifest['sources']:bind(source['path'],source['sha256'])
bind(__file__)
result={'identity':'r16-gpu-info-evidence/1','status':'PASS','baseline':spec['baselineGate'],'baselineGaps':bg, 'observedHelper':matches,'candidates':candidates,'historicalPid30224':'INFERRED_ONLY_NOT_DIRECTLY_IDENTIFIED','productAdopted':False,'qualification':'NOT_RUN','limits':'Audit PASS verifies preserved FAIL verdicts and actual GPU work only. Baseline contains a gap, distinct from its directly measured helper identity and later measured retirement. Neither candidate satisfies complete owned-process observation; gaps cannot establish absence. No product adoption, workload RSS claim or full GPU performance qualification.','hashes':bindings}
(OUT/'result.json').write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps({'status':'PASS','output':str(OUT/'result.json'),'observations':len(matches),'candidates':[{'measured':c['measuredSamples'],'gaps':len(c['gaps'])} for c in candidates]}))
