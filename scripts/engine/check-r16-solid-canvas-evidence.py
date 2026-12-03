"""Exact composed pixels, storage reduction and unchanged ordinary RSS verdict."""
import hashlib
import json
from pathlib import Path
import sys
import tempfile
import traceback
from PIL import Image

base = Path('artifacts/engine-functional/r16-solid-canvas-evidence')
base.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='run-', dir=base)).resolve()
report = {'identity': 'r16-solid-canvas-evidence/1', 'status': 'FAIL', 'qualification': 'NOT_RUN', 'cases': [], 'hashes': {}}
history = {}
def read(p): return json.loads(Path(p).read_text(encoding='utf8'))
def sha(p): return hashlib.sha256(Path(p).read_bytes()).hexdigest()
def bind(p): report['hashes'][str(p)] = sha(p)
def closure(p, historical=False):
    p = Path(p); d = read(p); bind(p)
    assert not d.get('changedInputs') and not d.get('skips')
    for source, h in d['hashes'].items():
        actual = p.parent / d['sourceSnapshots'][source] if source in d.get('sourceSnapshots', {}) else Path(source)
        if sha(actual) != h and historical: actual = history[(str(Path(source).resolve()).lower(), h)]
        assert sha(actual) == h, str(actual)
        bind(actual)
        if source in d.get('sourceSnapshots', {}): history[(str(Path(source).resolve()).lower(), h)] = actual
    for artifact, h in d.get('artifactHashes', {}).items():
        assert sha(artifact) == h, artifact
        bind(artifact)
    return d
def passed(p, n):
    d = closure(p)
    assert d['status'] == 'PASS' and len(d['cases']) == n and all(c['status'] == 'PASS' for c in d['cases'])
    return d
def pngs(d): return {Path(p).name: Path(p) for p in d['artifactHashes'] if p.endswith('.png')}

try:
    initial = closure('artifacts/engine-functional/R16/solid-canvas/run-faYDW0/result.json')
    old = closure('artifacts/engine-functional/R16/solid-canvas/run-PWffF5/result.json')
    new = passed('artifacts/engine-functional/R16/solid-canvas/run-uA4IY3/result.json', 2)
    assert [c['id'] for c in old['cases']] == [c['id'] for c in new['cases']]
    assert [c['status'] for c in old['cases']] == ['PASS', 'FAIL']
    assert set(old['hashes']) == set(new['hashes'])
    assert [p for p, h in old['hashes'].items() if new['hashes'][p] != h] == ['studio/electron/renderer/EngineViewport.tsx']
    before, after = old['cases'][0]['details']['probe'], new['cases'][0]['details']['probe']
    assert len(before) == len(after) == 51
    assert set(pngs(old)) == set(pngs(new)) and len(pngs(old)) == 51
    for a, b in zip(before, after):
        assert {k:v for k,v in a.items() if k not in ['width','height']} == {k:v for k,v in b.items() if k not in ['width','height']}
        if b['solid']: assert b['width'] == b['height'] == 1
        else: assert (a['width'], a['height']) == (b['width'], b['height'])
        name = str(b['dpi']) + '-' + b['name'] + '.png'
        with Image.open(pngs(old)[name]) as x, Image.open(pngs(new)[name]) as y:
            assert x.size == y.size == tuple(round(v*b['dpi']) for v in b['logical'])
            assert x.convert('RGBA').tobytes() == y.convert('RGBA').tobytes(), name
    report['cases'].append({'id': 'same-fixture-51-full-composed-pixels-input-errors-and-retirement', 'status': 'PASS', 'DPR': [1,1.5,2], 'solidStates': 39, 'fullResolutionStates': 12, 'maximumBaselineSolidPixels': max(r['width']*r['height'] for r in before if r['solid']), 'candidateSolidPixels': 1})
    source = Path('artifacts/engine-functional/r16-solid-canvas/run-lJ0iMa/EngineViewport-before-error-background-fix.tsx')
    history[(str(Path('studio/electron/renderer/EngineViewport.tsx').resolve()).lower(),sha(source))] = source
    failed_candidate = closure('artifacts/engine-functional/R16/solid-canvas/run-cqcQ0m/result.json', True)
    differences = []
    for name, p in pngs(initial).items():
        with Image.open(p) as a, Image.open(pngs(failed_candidate)[name]) as b:
            if a.size != b.size or a.convert('RGBA').tobytes() != b.convert('RGBA').tobytes(): differences.append(name)
    assert sorted(differences) == ['1-failure.png','1.5-failure.png','2-failure.png']
    with Image.open(pngs(initial)['2-default.png']) as cropped: assert cropped.size != (2560,1440)
    report['cases'].append({'id': 'first-candidate-error-background-and-original-cropped-probe-preserved', 'status': 'PASS', 'failedPixels': differences, 'resolution': 'Original error backdrop restored with bounded last-solid-color metadata. Effective baseline uses explicit per-DPR content dimensions and asserts full PNG dimensions; no prior failure relabelled.'})
    for task, run in [('canvas-frame-reuse','run-9YpTlf'),('canvas-hit-region','run-1BnUTd'),('viewport-image-owner','run-oFkMPy')]:
        passed(f'artifacts/engine-functional/R16/{task}/{run}/result.json',2)
    passed('artifacts/engine-functional/R16/public-audio2-delivery/run-50NQkx/result.json',6)
    report['cases'].append({'id': 'unchanged-frame-reuse-hit-image-lifetime-and-current-public-admission', 'status': 'PASS', 'scope': 'Original case scopes; synthetic component clicks are not physical input qualification.'})
    browser_path, audit_path = map(Path,sys.argv[1:3])
    browser=closure(browser_path); audit=passed(audit_path,7)
    assert str(browser_path) in audit['hashes'] and browser['cases'][0]['status']=='PASS'
    budgets=next(c['details'] for c in audit['cases'] if c['id']=='independent-original-first-warm-budget-verdict-preserved')
    assert browser['cases'][1]['status']==('PASS' if budgets['memoryBudget']==budgets['closeBudget']=='PASS' else 'FAIL')
    report['cases'].append({'id':'current-ordinary-host-lifecycle-original-budget-verdict','status':'PASS','budgets':budgets})
    report['status']='PASS'
    report['scope']='One-pixel raster for uniform empty Game clear color; populated/Scene/grid/WebGL keep full resolution. Actual composed pixels including fractional colors and alpha are byte-exact. Storage size is not process/GPU memory. Six diagnostic cycles are not full30/three-repeat qualification.'
except Exception: report['error']=traceback.format_exc()
bind(__file__)
(out/'result.json').write_text(json.dumps(report,indent=2),encoding='utf8')
print(json.dumps({'status':report['status'],'path':str(out/'result.json'),'cases':len(report['cases']),'error':report.get('error')}))
sys.exit(0 if report['status']=='PASS' else 1)
