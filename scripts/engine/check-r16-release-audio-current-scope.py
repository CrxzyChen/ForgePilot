"""Readmit exact native endpoint evidence after a single external TS host edit."""
import hashlib
import json
from pathlib import Path
import tempfile

ROOT=Path(__file__).resolve().parents[2]
BASE=ROOT/'artifacts/engine-functional/r16-p85-audio-currency'
OUT=Path(tempfile.mkdtemp(prefix='release-readmission-',dir=BASE))
AUDIT='artifacts/engine-functional/r16-release-audio-observation-endpoint/evidence-fxyqaroc/result.json'
OLD_FIXTURE='artifacts/engine-functional/R16/public-audio-journey-source/run-SS4Cpd/result.json'
CURRENT_FIXTURE='artifacts/engine-functional/R16/public-audio-journey-source/run-Jb50Gr/result.json'
GUARD='artifacts/r10-architecture/P68-01/run-GjD9N1/result.json'
EXPECTED_HOST=('studio/runtime-host/native-session-host.ts',
    '0d2a328b8f74a21f3f6ed3884ddb03b42d7b305fe155877c4585b0a851d9ba28',
    '8b0a4d878d635d0e7ed27abf75c87a2e627b8702235f16924c09275ca8b07a38')
cache={};bindings={};projections=[]
def sha(path):
    full=(ROOT/path).resolve()
    if full not in cache:
        with full.open('rb') as f: cache[full]=hashlib.file_digest(f,'sha256').hexdigest()
    return cache[full]
def bind(path,expected=None):
    actual=sha(path);assert expected is None or actual==expected,str(path)
    bindings[str((ROOT/path).resolve())]=actual
def read(path): bind(path);return json.loads((ROOT/path).read_text(encoding='utf8'))
def strict(path):
    data=read(path)
    assert data['status']=='PASS' and not any(data.get(k) for k in ['failures','skips','changedInputs'])
    assert all(c['status']=='PASS' for c in data['cases'])
    for field in ['hashes','artifactHashes']:
        for p,h in data.get(field,{}).items():bind(p,h)
    return data
def projection(path,expected,field):
    assert field=='hashes'
    assert (ROOT/path).resolve()==(ROOT/EXPECTED_HOST[0]).resolve()
    assert expected==EXPECTED_HOST[1] and sha(path)==EXPECTED_HOST[2]

audit=read(AUDIT)
assert audit['status']=='PASS' and len(audit['cases'])==4 and all(c['status']=='PASS' for c in audit['cases'])
assert not any(audit.get(k) for k in ['failures','skips','changedInputs'])
for field in ['hashes','artifactHashes']:
    for p,h in audit.get(field,{}).items():
        if sha(p)!=h:
            projection(p,h,field)
            projections.append(dict(receipt=AUDIT,path=p,recorded=h,current=sha(p),
                scope='Node runtime-host is not loaded by the recorded standalone Rust Player/WASAPI command. Exact native sources/binary/fixture/helpers and actual dependency guard remain bound.'))
        bind(p)
assert len(projections)==1
current=strict(CURRENT_FIXTURE);old=read(OLD_FIXTURE)
old_package=old['cases'][0]['details']['package'];new_package=current['cases'][0]['details']['package']
assert (ROOT/old_package).read_bytes()==(ROOT/new_package).read_bytes()
assert json.loads((ROOT/old_package).read_text(encoding='utf8'))==json.loads((ROOT/new_package).read_text(encoding='utf8'))
bind(old_package);bind(new_package)
guard=strict(GUARD);assert len(guard['cases'])==4
assert audit['cases'][1]['parents']==6
assert audit['cases'][1]['committedTicks']==4200
assert audit['cases'][2]['checks']==90 and audit['cases'][2]['windows']==72
assert audit['cases'][3]['negatives']==24
controls=[]
for name,args in [('artifact-drift',(EXPECTED_HOST[0],EXPECTED_HOST[1],'artifactHashes')),
                  ('different-historical-host',(EXPECTED_HOST[0],'0'*64,'hashes')),
                  ('different-product-source',('studio/electron/renderer/native-audio-output-v2.ts',EXPECTED_HOST[1],'hashes'))]:
    try:projection(*args)
    except AssertionError:controls.append(dict(id=name,status='PASS'))
    else:raise AssertionError('Unapproved projection: '+name)
bind(__file__)
changed=[p for p,h in bindings.items() if hashlib.sha256(Path(p).read_bytes()).hexdigest()!=h]
assert not changed
report=dict(identity='r16-release-audio-current-scope/1',status='PASS',failures=[],skips=[],changedInputs=[],
    cases=[dict(id='exact-original-native-signal-and-control-audit',status='PASS',details=audit['cases']),
        dict(id='current-compiler-full-json-and-wire-bytes-identical',status='PASS',details=dict(original=old_package,current=new_package,sha256=sha(old_package))),
        dict(id='strict-external-host-only-source-admission-and-actual-guard',status='PASS',details=dict(projections=projections,guard=GUARD,rejectionControls=controls))],
    hashes=bindings,artifactHashes={},qualification='NOT_RUN',
    scope='Six original Release parents/90signal checks/72actionwindows/27control checks retained. Only this native endpoint scope readmitted; old complete report not relabelled. No Studio parity, exact waveform/phase, distinct device, memory/GPU or whole-round qualification.')
(OUT/'result.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(status='PASS',receipt=str(OUT/'result.json'),bindings=len(bindings),controls=len(controls))))
