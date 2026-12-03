"""Bind Canvas work reduction, subscriber ownership and the unchanged RSS failure."""
import hashlib
import json
from pathlib import Path
import sys
import tempfile
import traceback
from PIL import Image

base = Path('artifacts/engine-functional/r16-canvas-reuse-evidence')
base.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='run-', dir=base)).resolve()
report = {'identity': 'r16-canvas-reuse-evidence/1', 'status': 'FAIL', 'qualification': 'NOT_RUN', 'cases': [], 'hashes': {}}
history = {}

def read(p): return json.loads(Path(p).read_text(encoding='utf8'))
def sha(p): return hashlib.sha256(Path(p).read_bytes()).hexdigest()
def bind(p): report['hashes'][str(p)] = sha(p)

def closure(p, historical=False):
    p = Path(p); d = read(p); bind(p)
    assert not d.get('changedInputs') and not d.get('skips')
    for source, h in d['hashes'].items():
        actual = p.parent / d['sourceSnapshots'][source] if source in d.get('sourceSnapshots', {}) else Path(source)
        if sha(actual) != h and historical:
            actual = history[(str(Path(source).resolve()).lower(), h)]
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

try:
    old = closure('artifacts/engine-functional/R16/canvas-frame-reuse/run-8WdqhR/result.json')
    owned_old = closure('artifacts/engine-functional/R16/render-payload-ownership/run-HDIaCn/result.json')
    new = passed('artifacts/engine-functional/R16/canvas-frame-reuse/run-NtXYoo/result.json', 2)
    assert [c['id'] for c in old['cases']] == [c['id'] for c in new['cases']]
    assert [c['status'] for c in old['cases']] == ['PASS', 'FAIL']
    assert [p for p, h in old['hashes'].items() if new['hashes'][p] != h] == ['studio/electron/renderer/EngineViewport.tsx']
    assert set(new['hashes']) - set(old['hashes']) == {'studio/resource-validation/native-immutable-data.ts'}
    assert new['hashes']['studio/resource-validation/native-immutable-data.ts'] == owned_old['hashes']['studio/resource-validation/native-immutable-data.ts']
    before, after = [d['cases'][0]['details']['probe'] for d in [old, new]]
    assert before['stablePaints'] == 600 and before['stablePixelCommands'] == 1244160000
    assert after == {**before, 'stablePaints': 0, 'stablePixelCommands': 0}
    assert len(after['invalidations']) == 12 and after['renderTick'] == '634'
    pngs = [next(p for p in d['artifactHashes'] if p.endswith('viewport.png')) for d in [old, new]]
    with Image.open(pngs[0]) as a, Image.open(pngs[1]) as b:
        assert a.size == b.size and a.convert('RGBA').tobytes() == b.convert('RGBA').tobytes()
    report['cases'].append({'id': 'same-fixture-600-frames-12-invalidations-exact-pixels', 'status': 'PASS', 'before': before, 'after': after})
    owned = passed('artifacts/engine-functional/R16/render-payload-ownership/run-DZ9gnq/result.json', 4)
    assert [c['id'] for c in owned_old['cases']] == [c['id'] for c in owned['cases']]
    assert [c['status'] for c in owned_old['cases']] == ['PASS', 'FAIL', 'FAIL', 'PASS']
    changed = {p for p, h in owned_old['hashes'].items() if owned['hashes'][p] != h}
    assert changed == {'studio/workspace/native-runtime-publication.ts', 'studio/workspace/runtime-publication-subscription.ts', 'studio/electron/renderer/EngineViewport.tsx'}
    assert owned['cases'][0]['details']['warmOwnKeyTraversals'] == 0
    report['cases'].append({'id': 'same-fixture-cold-detached-ownership-zero-warm-traversals', 'status': 'PASS'})
    hit = passed('artifacts/engine-functional/R16/canvas-hit-region/run-iWqgc5/result.json', 2)
    passed(sys.argv[1], 2)
    assert [r['tick'] for r in hit['cases'][0]['details']['probe']['inputs'][:16]] == list(range(1, 17))
    regressions = [('R16/workbench-runtime-store/run-cKAiFl', 3), ('R16/audio2-publication/run-LZ8bvl', 13), ('R16/public-audio2-delivery/run-ErxwvN', 6), ('R15/studio-render-publication-delta/run-tAXI0A', 1)]
    for path, count in regressions: passed('artifacts/engine-functional/' + path + '/result.json', count)
    passed('artifacts/r10-architecture/P68-01/run-DGfrDj/result.json', 4)
    for path, requests in [('artifacts/r10-publication-refresh-ownership-v1/run-LVaMii/result.json', 3), ('artifacts/r10-publication-refresh-ownership-v2/run-VmlLrI/result.json', 4)]:
        d = closure(path)
        assert d['status'] == 'PASS' and len(d['rows']) == 3
        assert all(r['refreshRequests'] == requests and r['published'] == 3 and r['removed'] == 1 for r in d['rows'])
    report['cases'].append({'id': 'hit-input-image-lifetime-original-publication-refresh-and-real-dependencies', 'status': 'PASS', 'inputScope': 'DOM synthetic component clicks; ordinary Workbench OS input audited separately'})
    failed = closure('artifacts/engine-functional/R16/studio-canvas-reuse-repetition-1/run-PgGALa/result.json', True)
    diagnostic = closure('artifacts/engine-functional/R16/canvas-eligibility/run-IcqaQN/result.json', True)
    assert failed['status'] == 'FAIL' and all(c['status'] == 'FAIL' for c in failed['cases'])
    assert diagnostic['status'] == 'PASS'
    current = closure('artifacts/engine-functional/R16/studio-canvas-reuse-repetition-1/run-5ENrMq/result.json')
    assert [c['status'] for c in current['cases']] == ['PASS', 'FAIL']
    raw = Path(current['cases'][0]['details']['receipt']).parent
    cycles = read(raw / 'cycles.json'); rows = read(raw / 'raster-work.json')
    assert len(rows) == len(cycles) == 6
    for c, row in zip(cycles, rows):
        frames = c['frames']
        reused = sum(int(b['raster']['renderTick']) > int(a['raster']['renderTick']) and b['raster']['paints'] == a['raster']['paints'] for a, b in zip(frames, frames[1:]))
        assert row == {'cycle': c['cycle'], 'frames': 120, 'firstPaints': frames[0]['raster']['paints'], 'lastPaints': frames[-1]['raster']['paints'], 'reusedAdvancingFrames': reused}
        assert reused > 0
    audit = passed('artifacts/engine-functional/r16-current-lifecycle-evidence/run-ckgzvg8j/result.json', 7)
    budgets = next(c['details'] for c in audit['cases'] if c['id'] == 'independent-original-first-warm-budget-verdict-preserved')
    assert budgets['memoryBudget'] == 'FAIL' and budgets['closeBudget'] == 'PASS'
    report['cases'].append({'id': 'failed-first-host-attempt-retained-real-host-reuse-and-original-RSS-failure', 'status': 'PASS', 'raster': rows, 'budgets': budgets})
    report['status'] = 'PASS'
    report['scope'] = 'Image-free immutable Canvas Game frames only; no simulation skip. Exact pixel command work is not GPU allocation bytes. Six cycles do not qualify full30/three repetitions or physical device/DPI requirements. No RSS improvement or sole-cause claim.'
except Exception:
    report['error'] = traceback.format_exc()
bind(__file__)
(out / 'result.json').write_text(json.dumps(report, indent=2), encoding='utf8')
print(json.dumps({'status': report['status'], 'path': str(out / 'result.json'), 'cases': len(report['cases']), 'error': report.get('error')}))
sys.exit(0 if report['status'] == 'PASS' else 1)
