"""Audit raw real-renderer retirement; preserve the exact failing baseline."""
import copy
import difflib
import hashlib
import json
from pathlib import Path
import sys
import tempfile

ROOT = Path('D:/game-creator')
def read(p): return json.loads(Path(p).read_text(encoding='utf-8'))
bindings = {}
def bind(p, expected=None):
    p=Path(p).resolve()
    if str(p) not in bindings:
        with p.open('rb') as f: bindings[str(p)]=hashlib.file_digest(f,'sha256').hexdigest()
    actual=bindings[str(p)]
    assert expected is None or actual==expected,str(p)
    return actual

def validate(row):
    assert row['status']=='PASS' and not row['failures']
    assert row['synchronousThrow'] is False and row['samePromise'] is True
    assert row['failureObjectsPreserved'] is True
    assert row['closeCalls']==row['resets']==1
    assert row['latePublication']=='NATIVE_UI_VIEW_CLOSED' and row['retiredInputRoutes']==0
    assert row['liveInput']['intercepted'] and row['liveInput']['work']['accepted']==row['liveInput']['work']['completed']==1
    assert row['retiredInputIntercepted'] is False and row['inputWorkAfterRetiredEvents']==row['after']['input']
    assert row['before']['surface']['nodes']==24 and row['before']['surface']['glyphs']['entries']>0
    assert row['before']['resources']['decodedBytes']==1024 and row['ink']>100
    assert row['remainingNodes']==row['registeredFonts']==0 and all(p==0 for p in row['canvasPixels'])
    w=row['after'];g=w['surface']['glyphs'];r=w['resources']
    assert w['closed'] and w['sequence'] is None and w['viewport']['closed'] and w['input']['pending']==0
    assert w['surface']['nodes']==w['surface']['spareNodes']==0
    assert all(g[k]==0 for k in ['entries','bytes','leases','measurementPixels'])
    assert r['closed'] and not r['fontRegistered'] and r['images']==r['decodedBytes']==r['sharedFont']['registeredOwners']==0
    stages=['unsubscribe','viewport','input-reset','surface','resource','native-close']
    assert row['events']==stages
    expected=([f'CONTROLLED_{s}' for s in ['unsubscribe','input-reset','native-close']] if row['kind']=='combined-failures'
        else [] if row['kind']=='ordinary' else ['CONTROLLED_'+row['kind'].removesuffix('-failure')])
    assert sorted(row['closeErrors'])==sorted(expected)
    assert len(row['checks'])==10 and all(c['status']=='PASS' for c in row['checks'])

baseline_path=ROOT/'artifacts/engine-functional/R16/ui-view-cleanup-failure/run-KTKunC/result.json'
current_path=Path(sys.argv[1]);baseline=read(baseline_path);current=read(current_path)
cfg=read(ROOT/'docs/testing/R16-UI-VIEW-CLEANUP-FAILURE-v1.json')
for gate_path,gate in [(baseline_path,baseline),(current_path,current)]:
    bind(gate_path)
    assert [c['id'] for c in gate['cases']]==cfg['cases']
    assert gate['changedInputs']==gate['skips']==[]
    for p,h in gate['hashes'].items(): bind(gate_path.parent/gate['sourceSnapshots'][p],h)
    for p,h in gate['artifactHashes'].items(): bind(p,h)
assert [c['status'] for c in baseline['cases']]==['PASS','FAIL','FAIL','PASS','FAIL','FAIL','PASS','FAIL']
assert current['status']=='PASS' and current['failures']==[]
for p,h in current['hashes'].items():bind(p,h)
assert set(baseline['hashes'])==set(current['hashes'])
changed=[p for p in baseline['hashes'] if baseline['hashes'][p]!=current['hashes'][p]]
assert set(changed)=={'studio/electron/renderer/native-ui-view-v2.ts','scripts/engine/r16-ui-view-cleanup-probe.mjs'}
product='studio/electron/renderer/native-ui-view-v2.ts'
before=(baseline_path.parent/baseline['sourceSnapshots'][product]).read_text(encoding='utf-8')
after=(ROOT/product).read_text(encoding='utf-8')
assert before.split('  dispose(): Promise<void> {')[0]==after.split('  dispose(): Promise<void> {')[0]
assert "['NATIVE_UI_SESSION_STALE', 'WORKSPACE_CHANGED'].includes(" in before and "['NATIVE_UI_SESSION_STALE', 'WORKSPACE_CHANGED'].includes(" in after
raw=Path(current['cases'][0]['details']['receipt']).parent
old_raw=Path(baseline['cases'][0]['details']['receipt']).parent
rows=[read(raw/(kind+'.json')) for kind in cfg['cases']]
for kind,row in zip(cfg['cases'],rows):
    validate(row)
    old=read(old_raw/(kind+'.json'))
    assert row['versions']==old['versions']
    # Original nine assertions retain exact identity; the tenth strengthens error identity.
    assert [c['id'] for c in row['checks'][:9]]==[c['id'] for c in old['checks']]
    assert {k:v for k,v in row['before'].items() if k!='input'}=={k:v for k,v in old['before'].items() if k!='input'}
    assert row['before']['input']==dict(accepted=1,completed=1,consumed=1,canceled=0,rejected=0,pending=0)
    assert row['ink']==old['ink']
    process=read(raw/(kind+'-process.json'))
    assert process['exit']==0 and process['timedOut'] is False
controls=[]
for name,mutate in [
    ('retained-font',lambda r:r['after']['resources'].update(fontRegistered=True)),
    ('retained-pixels',lambda r:r['canvasPixels'].__setitem__(0,1)),
    ('receiver-live',lambda r:r['after'].update(sequence=2)),
    ('duplicate-native-close',lambda r:r.update(closeCalls=2)),
    ('silent-cleanup-error',lambda r:r.update(closeErrors=[])),
    ('lost-error-object',lambda r:r.update(failureObjectsPreserved=False)),
    ('unretired-input',lambda r:r.update(retiredInputRoutes=1)),
    ('still-intercepting-input',lambda r:r.update(retiredInputIntercepted=True)),
    ('ineffective-live-input-control',lambda r:r['liveInput'].update(intercepted=False)),
    ('skipped-resource-stage',lambda r:r['events'].remove('resource')),
]:
    row=copy.deepcopy(rows[-1]);mutate(row)
    try:validate(row)
    except AssertionError:controls.append(name)
    else:raise AssertionError('Accepted corruption: '+name)
bind(__file__)
out=Path(tempfile.mkdtemp(prefix='record-',dir=ROOT/'artifacts/engine-functional/r16-ui-view-cleanup'))
(out/'product.diff').write_text(''.join(difflib.unified_diff(before.splitlines(True),after.splitlines(True),fromfile='baseline/'+product,tofile='current/'+product)),encoding='utf-8')
bind(out/'product.diff')
record=dict(identity='r16-ui-view-cleanup-record/1',status='SCOPED_RENDERER_RETIREMENT_REPAIR_VERIFIED',
    baseline=str(baseline_path),current=str(current_path),baselineCases=dict(passed=3,failed=5),currentCases=8,
    originalCheckIdentitiesPreserved=72,additionalFailureObjectChecks=8,strongerLiveAndRetiredInputChecks=8,corruptionControls=controls,
    exactLiveWorkAndInkParity=True,onlyChangedProductSource=product,bindings=bindings,
    qualification='NOT_RUN',formalAdmission=False,formalProgress='33/48',
    scope='Eight real independent Electron renderer processes; historical reset packet and controlled API failure boundaries, actual font/PNG/glyph/canvas resources. Native close invocation observed; no real native host or arbitrary failing-stage internal release claim.',
    remaining='Does not establish the cause of successful-session RSS growth, bounded trend, full Workbench/native lifecycle, GPU timing or full R16 qualification.')
path=out/'record.json';path.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps(dict(path=str(path),sha256=hashlib.sha256(path.read_bytes()).hexdigest(),status=record['status'],checks=80,controls=len(controls),bindings=len(record['bindings']))))
