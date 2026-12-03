"""Verify a bounded renderer repair, preserving original qualification gaps."""
import hashlib
import json
from pathlib import Path
import tempfile

ROOT=Path(__file__).resolve().parents[2]
def read(p):return json.loads(Path(p).read_text(encoding='utf-8-sig'))
def sha(p):
    with Path(p).open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def ref(p):return dict(path=str(Path(p).resolve()),sha256=sha(p))
bindings={}
def bind(p,h=None):
    p=Path(p).resolve();actual=sha(p);assert h is None or actual==h,str(p);bindings[str(p)]=actual;return p
def gate(rel,count):
    p=bind(ROOT/rel);v=read(p)
    assert v['status']=='PASS' and len(v['cases'])==count
    assert v['failures']==v['skips']==v['changedInputs']==[]
    assert all(c['status']=='PASS' for c in v['cases'])
    for path,h in {**v['hashes'],**v['artifactHashes']}.items():bind(path,h)
    return p,v

before_path=bind(ROOT/'artifacts/engine-functional/R18/projected-frustum-before/run-5F5gPp/result.json');before=read(before_path)
assert before['status']=='PASS' and before['scope']=='BASELINE'
assert before['cases'][0]['details']['multiplications']==[2048,2048]
for p,stored in before['sourceSnapshots'].items():bind(before_path.parent/stored,before['hashes'][p])
after_path,after=gate('artifacts/engine-functional/R18/projected-frustum/run-ooAhqH/result.json',3)
legacy_path,legacy=gate('artifacts/engine-functional/R15/studio-numeric-cache/run-6L18Ki/result.json',2)
gpu_path,gpu=gate('artifacts/engine-functional/R18/projected-frustum-viewport/run-1QwBIf/result.json',1)
assert after['cases'][0]['details']['multiplications']==[2048,0]
assert after['cases'][0]['details']['oracleComparisons']==4096
assert legacy['cases'][1]['details']['oracleComparisons']==9600
d=gpu['cases'][0]['details'];assert d['drawables']==672 and d['actors']==32 and d['originalPixelPairs']==4
for pair in d['comparisons']:
    for row in d['rows']:assert sha(Path(row['raw']).parent/pair['name'])==pair['sha256']
for row in d['rows']:
    r=read(row['raw']);assert r['release']['owned']==0
    assert r['lifecycle']['device']['actualDeviceLost'] and r['lifecycle']['device']['actualDeviceRestored']
numeric=d['rows'][1]['samples'][-1]['numeric'];assert numeric==dict(calls=9600,prepared=3008,reused=6592)
checks_path=bind(ROOT/'artifacts/engine-functional/r18-projected-frustum/legacy-i_2782jn/targeted-checks.json');checks=read(checks_path)
assert checks['typecheck']['exit']==0 and checks['lint'][1]['exit']==0
assert checks['lint'][2]['exit']==1 and checks['lint'][2]['stdout'].count('error ')==1
assert '1230:45: error unicorn(no-new-array)' in checks['lint'][0]['stdout']
assert '1230:45: error unicorn(no-new-array)' in checks['lint'][2]['stdout']
old_key=next(p for p in before['sourceSnapshots'] if Path(p).name=='webgl3d-renderer.ts')
old_lines=(before_path.parent/before['sourceSnapshots'][old_key]).read_text().splitlines()
new_lines=(ROOT/'studio/electron/renderer/webgl3d-renderer.ts').read_text().splitlines()
assert old_lines[1229]==new_lines[1229]

previous_path=bind(ROOT/'artifacts/engine-functional/r18-studio-720p-collection/verified-tp6k4hfk/record.json');previous=read(previous_path)
allowed={'studio/electron/renderer/webgl3d-renderer.ts','studio/electron/renderer/studio-presentation-numeric-cache.ts'}
changes=[];checked=0
for path,h in previous['bindings'].items():
    p=Path(path)
    try:rel=p.relative_to(ROOT).as_posix()
    except ValueError:continue
    if not rel.startswith(('studio/','crates/','lib/','schemas/')):continue
    actual=sha(p);checked+=1;bindings[str(p.resolve())]=actual
    if actual!=h:
        assert rel in allowed,rel
        changes.append(dict(path=rel,before=h,current=actual))
assert {c['path'] for c in changes}==allowed
profile=bind(ROOT/'artifacts/engine-functional/r18-current-720p-profile/verified-wtPpfG/record.json')
bind(__file__);bind(ROOT/'docs/testing/R18-PROJECTED-FRUSTUM-REUSE-v1.json')
out=Path(tempfile.mkdtemp(prefix='verified-',dir=ROOT/'artifacts/engine-functional/r18-projected-frustum'))
record=dict(identity='r18-projected-frustum-repair/1',status='PASS_PRODUCT_REPAIR_NOT_PERFORMANCE',
    originalCases=['P91-02-C1','P91-02-C3'],failureBaseline=ref(before_path),profile=ref(profile),
    gates=[ref(p) for p in [after_path,legacy_path,gpu_path]],targetedChecks=ref(checks_path),
    summary=dict(gateCases=6,actualStaticObjects=1024,warmMainShadowMultiplicationsBefore=2048,warmMainShadowMultiplicationsAfter=0,
                 newOracleComparisons=4096,legacyFrustumComparisons=9600,realViewportDrawables=672,realControllerActors=32,exactPixelPairs=4,
                 actualProjectedCalls=numeric['calls'],actualCacheMisses=numeric['prepared'],actualReuses=numeric['reused'],retainedGlAfterClose=0),
    sourceApplicability=dict(previous=ref(previous_path),checkedProductBindings=checked,changes=changes,
        review='Only renderer numeric caching changed. Real ordinary EngineViewport exercises static meshes, selected controllers, attachments, main/shadow consumers, resize, context restoration and release against frozen original renderer/cache. Compiler, command, approval, rollback, native host, geometry observer and shell source epochs remain unchanged. Prior whole-functional executions retain their original epochs; this is affected-renderer applicability, not a new139-case or12600-draw execution.'),
    limitations=['Work elimination and exact pixels do not establish60Hz/full-frame/GPU/input qualification.',
        'Current renderer lint retains exactly one unchanged no-new-array diagnostic at line1230. Standalone copied baseline also reports import-resolution/type errors because relative paths moved; those are test-path errors, not product regressions. Targeted product TypeScript check and cache lint pass.',
        'Frozen baseline described static primitive transforms; selected actual fixture rows are1024static OBJ drawables. Work test uses controlled unit bounds with actual transforms. Real672-object viewport covers original geometry and controllers.',
        'Old and new source performance measurements remain separate. No fresh full continuous window or formal criteria promoted.'],
    preservedPreflightFailures=checks['preflightFailures'],bindings=bindings,qualification='NOT_RUN',formalAdmission=False)
(out/'record.json').write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps(dict(record=ref(out/'record.json'),summary=record['summary'],sourceChanges=changes),ensure_ascii=False))
