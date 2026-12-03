"""Compare exact scoped CSS construction and non-overlapping trace CPU scopes."""
import hashlib
import json
from pathlib import Path
import sys
import tempfile


def read(p):
    return json.loads(Path(p).read_text(encoding='utf8'))


def sha(p):
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()


before_path, after_path, manifest_path = map(Path, sys.argv[1:4])
manifest = read(manifest_path)
substitutions = {Path(p).resolve(): Path(v['snapshot']) for p, v in manifest.items()}
style = Path('studio/electron/renderer/styles.css')
old_style = substitutions[style.resolve()]
assert sha(old_style) == manifest[str(style)]['sha256']
expected = old_style.read_text().replace(
    '.runtime-summary-grid article {\n  display: grid;\n  gap: 7px;',
    '.runtime-summary-grid article {\n  display: grid;\n  gap: 7px;\n  contain: layout paint;',
).replace(
    '.status-bar {\n  display: flex;\n  align-items: center;\n  gap: 13px;\n  overflow: hidden;',
    '.status-bar {\n  display: flex;\n  align-items: center;\n  gap: 13px;\n  overflow: hidden;\n  contain: layout paint;',
)
assert expected == style.read_text()
base = Path('artifacts/engine-functional/r16-status-paint-comparison')
base.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='run-', dir=base))
inputs = [Path(__file__), before_path, after_path, manifest_path, old_style, style]
stages = []
for stage, gate_path in [('before', before_path), ('after', after_path)]:
    gate = read(gate_path)
    assert gate['status'] == 'PASS' and not gate['skips'] and not gate['changedInputs']
    for path, h in (gate['hashes'] | gate['artifactHashes']).items():
        actual = substitutions.get(Path(path).resolve(), Path(path)) if stage == 'before' else Path(path)
        assert sha(actual) == h, str(actual)
    case = next(c for c in gate['cases'] if c['id'] == 'ordinary-public-steady-workload-and-raw-Chromium-timing-layers')
    root = Path(case['details']['receipt']).parent
    result = read(root / 'result.json')
    events = read(root / 'trace.json')['traceEvents']
    assert result['traceComplete']['dataLossOccurred'] is False
    assert result['measured']['lastTick'] - result['measured']['firstTick'] == 600
    pid = next(m['pid'] for m in result['metrics'] if m['type'] == 'Tab')
    lo = next(e['ts'] for e in events if e['name'] == 'r16-measured-start' and e['pid'] == pid)
    hi = next(e['ts'] for e in events if e['name'] == 'r16-measured-end' and e['pid'] == pid)
    scopes = {}
    for name in ['Layout', 'Paint', 'RasterTask']:
        selected = [(i, e) for i, e in enumerate(events) if e['pid'] == pid and e['name'] == name and e['ph'] == 'X' and lo <= e['ts'] < hi]
        inside = [(i, e) for i, e in selected if e['ts'] + e['dur'] <= hi]
        outer = []
        for index, event in sorted(inside, key=lambda p: (p[1]['tid'], p[1]['ts'], -p[1]['dur'])):
            if not outer or outer[-1][1]['tid'] != event['tid'] or outer[-1][1]['ts'] + outer[-1][1]['dur'] <= event['ts']:
                outer.append((index, event))
            else:
                assert event['ts'] + event['dur'] <= outer[-1][1]['ts'] + outer[-1][1]['dur'], 'Partial scope overlap'
        assert outer and all('tdur' in e for _, e in outer), 'Missing thread CPU duration'
        scopes[name] = {
            'completeEvents': len(inside), 'outerEvents': len(outer),
            'boundaryEventIndices': [i for i, e in selected if e['ts'] + e['dur'] > hi],
            'outerEventIndices': [i for i, _ in outer],
            'cpuMs': sum(e['tdur'] for _, e in outer) / 1000,
            'wallMs': sum(e['dur'] for _, e in outer) / 1000,
        }
    stages.append({'stage': stage, 'raw': str(root), 'markerSpanMs': (hi - lo) / 1000, 'scopes': scopes})
report = {
    'identity': 'r16-status-paint-comparison/1', 'status': 'PASS', 'qualification': 'NOT_RUN',
    'cases': [
        {'id': 'exact-two-css-containment-declarations-and-both-source-artifact-closures', 'status': 'PASS'},
        {'id': 'both600-tick-no-data-loss-traces-and-nested-scope-removal', 'status': 'PASS'},
    ],
    'stages': stages,
    'paintCpuReductionPercent': 100 * (1 - stages[1]['scopes']['Paint']['cpuMs'] / stages[0]['scopes']['Paint']['cpuMs']),
    'limits': 'One sequential traced pair. CPU tdur of outer Paint scopes is not whole-frame CPU, GPU time or memory qualification. Layout and RasterTask results retained even without improvement. Complete scopes only; any end-crossing indices explicitly retained. No budget acceptance from relative improvement.',
    'hashes': {str(p): sha(p) for p in inputs},
}
(out / 'result.json').write_text(json.dumps(report, indent=2), encoding='utf8')
print(json.dumps({'path': str(out / 'result.json'), 'status': report['status'], 'paintCpuReductionPercent': report['paintCpuReductionPercent'], 'stages': [{**s, 'scopes': {n: {k: v for k, v in x.items() if 'Indices' not in k} for n, x in s['scopes'].items()}} for s in stages]}))
