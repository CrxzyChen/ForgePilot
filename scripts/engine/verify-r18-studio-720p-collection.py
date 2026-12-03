"""Bind current geometry collection to original draw/commit obligations."""
import copy
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile
from r18_studio_draw_ledger import assemble

ROOT=Path(__file__).resolve().parents[2]
def read(p): return json.loads(Path(p).read_text(encoding='utf-8-sig'))
def sha(p):
    with Path(p).open('rb') as f: return hashlib.file_digest(f,'sha256').hexdigest()
bindings={}
def bind(p,h=None):
    p=Path(p).resolve();actual=sha(p);assert h is None or actual==h,str(p);bindings[str(p)]=actual;return p
def ref(p): return dict(path=str(Path(p).resolve()),sha256=sha(p))

manifest_path=bind(sys.argv[1]);manifest=read(manifest_path);execution=read(bind(manifest_path.parent/'execution.json'))
assert [(r['preset'],r['status'],r['exitCode']) for r in execution]==[(p,'PASS',0) for p in ['2d','3d','mixed']]
for p,h in manifest['bindings'].items(): bind(p,h)
for p in [__file__,ROOT/'scripts/engine/run-r18-studio-720p-collection.py',ROOT/'scripts/engine/r18_studio_draw_ledger.py']:bind(p)
gate_paths=[];rows=[];controls=[]
def geometry(draws):
    g=draws.get('geometry');assert isinstance(g,dict)
    assert g==dict(width=1280,height=720,devicePixelRatio=1,checks=8400+draws['pending'])
    assert type(g['checks']) is int and type(g['width']) is int and type(g['height']) is int
    assert type(g['devicePixelRatio']) in (int,float)
for cell in execution:
    raw_path=bind(cell['raw']);raw=read(raw_path);p=read(bind(cell['prepared']))
    for name,h in {**p['sourceHashes'],**p['artifactHashes']}.items():bind(name,h)
    gate_line=next(line for line in Path(cell['stdout']).read_text(encoding='utf-8').splitlines() if line.startswith('PASS studio-720p-collection:'))
    gate_path=Path(gate_line.split('; ',1)[1])/'result.json';gate=read(bind(gate_path));gate_paths.append(ref(gate_path))
    assert gate['status']=='PASS' and gate['failures']==gate['skips']==gate['changedInputs']==[] and len(gate['cases'])==1
    for name,h in {**gate['hashes'],**gate['artifactHashes']}.items():bind(name,h)
    assert raw['status']=='PASS' and raw['sourcePreserved'] and raw['exit']==dict(code=0,signal=None) and not raw['retirement']['alive']
    assert not raw.get('logOverflow') and raw['ledger']['finalCount']==1
    geometry(raw['draws']);assembled=assemble(raw['draws'],raw['ledger']['report'])
    assert assembled['simulation']['commits']+assembled['retiredTailCommits']==raw['ledger']['report']['commits']
    for v in [raw['viewport'],raw['finalViewport']]:
        assert v['width']==1280 and v['height']==720 and v['dpr']==1 and v['visible'] and v['pointsVisible']
        assert v['drawingBuffer']==dict(width=1280,height=720,lost=False)
    checked=subprocess.run([sys.executable,'-X','utf8',str(ROOT/'scripts/engine/verify-r18-studio-continuous-collection.py'),str(raw_path)],capture_output=True,text=True,encoding='utf-8')
    assert checked.returncode==0,checked.stderr
    original=read(bind(json.loads(checked.stdout)['record']));assert len(original['controls'])==18
    for name,h in original['sourceHashes'].items():bind(name,h)
    rows.append(dict(preset=cell['preset'],raw=ref(raw_path),draws=len(raw['draws']['frames']),geometryChecks=raw['draws']['geometry']['checks'],
        allCommits=len(raw['ledger']['report']['commits']),measuredCommits=len(assembled['measuredSimulation']),elapsedMs=raw['elapsedMs'],
        originalControls=len(original['controls']),originalVerification=ref(json.loads(checked.stdout)['record'])))
    for name,mutate in [
        ('missing',lambda d:d.pop('geometry')),('wrong-width',lambda d:d['geometry'].update(width=623)),
        ('wrong-height',lambda d:d['geometry'].update(height=260)),('wrong-dpr',lambda d:d['geometry'].update(devicePixelRatio=1.5)),
        ('boolean-dpr',lambda d:d['geometry'].update(devicePixelRatio=True)),
        ('missing-check',lambda d:d['geometry'].update(checks=d['geometry']['checks']-1)),
        ('extra-check',lambda d:d['geometry'].update(checks=d['geometry']['checks']+1)),
    ]:
        d=copy.deepcopy(raw['draws']);mutate(d)
        try: geometry(d)
        except AssertionError: controls.append(dict(preset=cell['preset'],name=name,status='REJECTED'))
        else: raise AssertionError('Accepted '+name)
baseline=read(bind(ROOT/'artifacts/engine-functional/R18/draw-geometry/run-QjpJl6/result.json'))
assert baseline['status']=='FAIL' and len(baseline['failures'])==15
snapshot=ROOT/'artifacts/engine-functional/R18/draw-geometry/run-QjpJl6/original-viewport-draw-observation.ts'
bind(snapshot,baseline['hashes']['studio/electron/renderer/viewport-draw-observation.ts'])
for name in ['artifacts/engine-functional/R18/draw-geometry/run-5Zs9RU/result.json','artifacts/engine-functional/R18/studio-frame-observation/run-Xa5zJ2/result.json']:
    g=read(bind(ROOT/name));assert g['status']=='PASS' and g['failures']==g['skips']==g['changedInputs']==[]
    for path,h in {**g['hashes'],**g['artifactHashes']}.items():bind(path,h)
native=read(bind(ROOT/'artifacts/engine-functional/r18-current-release/prepared-QgucB9/build-binding.json'))
for path,h in native['sourceHashes'].items():bind(path,h)
prior_path=ROOT/'artifacts/engine-functional/r18-actual-viewport/verified-4FnAbt/record.json';prior=read(bind(prior_path));changed=[]
for path,h in prior['bindings'].items():
    if sha(path)==h:bind(path,h)
    else:
        assert Path(path).resolve()==(ROOT/'studio/electron/renderer/viewport-draw-observation.ts').resolve(),path
        bind(snapshot,h);bind(path);changed.append(path)
assert len(changed)==1
out=Path(tempfile.mkdtemp(prefix='verified-',dir=manifest_path.parent.parent))
record=dict(identity='r18-studio-720p-collection-review/1',status='PASS_GEOMETRY_BOUND_CONTINUOUS_COLLECTION',manifest=ref(manifest_path),rows=rows,
    summary=dict(presets=3,draws=sum(r['draws'] for r in rows),geometryChecks=sum(r['geometryChecks'] for r in rows),
        originalLedgerControls=54,newRawGeometryControls=len(controls),geometryUnitCases=16,originalObserverControls=21),controls=controls,gates=gate_paths,
    sourceApplicability=dict(previousGeometryReview=ref(prior_path),changed=changed,
        review='Only the optional internal draw-observer geometry selection changed after the previous UI review. Default absence remains zero geometry reads; existing21observer cases and actual component publication draws/retirement pass unchanged. Current ordinary3preset collections rebuild main,preload,worker,renderer with explicit collector selection; native Release source graph is unchanged. Prior full-functional execution keeps its original epoch; no new139-case execution or numerical performance admission.'),
    preservedFailures=[ref(ROOT/'artifacts/engine-functional/R18/draw-geometry/run-QjpJl6/result.json'),ref(ROOT/'artifacts/engine-functional/r18-studio-720p-collection/adapter-NafHA2/build-result.json')],
    bindings=bindings,qualification='NOT_RUN',formalAdmission=False,
    remaining=['Actual presentation/fullframe/GPU/physical-input association','Observer and reference-machine admission, three repetitions for numerical qualification','Independent memory calibration and residency qualification','Deferred audio/GPU and unavailable native192DPI'])
(out/'record.json').write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf-8');print(json.dumps(dict(record=str(out/'record.json'),summary=record['summary'])))
