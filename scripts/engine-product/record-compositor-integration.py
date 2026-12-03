"""Bind ordinary integration and reuse only the unchanged native MCP scope."""
import hashlib
import json
from pathlib import Path
import tempfile

ROOT = Path(__file__).resolve().parents[2]
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
hashes = {}
historical = []
baseline_path = ROOT/'artifacts/engine-product/N08/studio-compositor-before-f13lwuqw/result.json'
baseline = read(baseline_path)

def bind(p):
    p = Path(p).resolve(); hashes[str(p)] = sha(p); return read(p)

def verify(bindings, allow_historical=False):
    for name, expected in bindings.items():
        p = Path(name).resolve()
        if sha(p) == expected:
            hashes[str(p)] = expected; continue
        saved = baseline['snapshots'].get(p.relative_to(ROOT).as_posix()) if allow_historical else None
        assert saved and saved['sha256'] == expected and sha(saved['snapshot']) == expected, name
        hashes[saved['snapshot']] = expected
        historical.append(dict(source=str(p), **saved))

old_path = ROOT/'artifacts/engine-functional/r16-memory-amendment-workbench/run-eCZJE7/candidate.json'
new_path = ROOT/'artifacts/engine-functional/r16-memory-amendment-workbench/run-sdPmFi/candidate.json'
old, new = bind(old_path), bind(new_path)
for key in ['sources', 'binaries', 'fixture']:
    verify(old[key], True); verify(new[key])
old_bins = {Path(p).relative_to(old['appRoot']).as_posix(): h for p,h in old['binaries'].items()}
new_bins = {Path(p).relative_to(new['appRoot']).as_posix(): h for p,h in new['binaries'].items()}
assert old_bins.keys() == new_bins.keys()
changed = [p for p in old_bins if old_bins[p] != new_bins[p]]
code_changes = ['dist/electron/main/main.js', 'dist/electron/main/main.js.map']
doc_changes = [p for p in changed if p.endswith(('/engine-product/docs/development/ENGINE-PLAN.json', '/engine-product/docs/development/ENGINE-CHECKLIST.md'))]
assert set(changed) == set(code_changes + doc_changes) and len(doc_changes) == 30
assert all(old_bins[p] == new_bins[p] for p in old_bins if p.startswith('dist/electron/engine-mcp/') and p not in doc_changes)
source_changes = [p for p in old['sources'] if p in new['sources'] and old['sources'][p] != new['sources'][p]]
assert list(map(Path, source_changes)) == [ROOT/'studio/electron/main.ts']
prior_main = Path(baseline['snapshots']['studio/electron/main.ts']['snapshot']).read_text(encoding='utf8')
current_main = (ROOT/'studio/electron/main.ts').read_text(encoding='utf8')
for line in ["import { applyStudioCompositorMemoryPolicy } from './compositor-memory-policy.ts';\n", 'applyStudioCompositorMemoryPolicy(app);\n']:
    assert current_main.count(line) == 1; current_main = current_main.replace(line, '')
assert current_main == prior_main
numeric_path = ROOT/'artifacts/engine-product/N08/native-control-evaluation-iajjq2ru/result.json'
numeric = bind(numeric_path); verify(numeric['hashes'], True)
assert numeric['status'] == 'WITHIN_CONTROL_NUMERIC_ENVELOPE' and numeric['errors'] == []
assert len(numeric['cells']) == 3 and all(c['status'] == 'WITHIN_CONTROL_NUMERIC_ENVELOPE' and not c['errors'] and not c['failures'] for c in numeric['cells'])
capture = bind(numeric['receipt']['path']); actor = bind(capture['actorReceipt']['path'])
assert capture['coverage']['status'] == 'COMPLETE_SAMPLED_WINDOW'
assert capture['retirement']['status'] == 'OBSERVED_OWNERS_RETIRED'
assert actor['status'] == 'PASS' and len(actor['cases']) == 4 and all(c['status'] == 'PASS' for c in actor['cases'])
assert actor['failures'] == actor['skips'] == actor['changedInputs'] == []
checks = []
for relative, count, historical_ok in [
    ('artifacts/engine-product/N08/compositor-capacity-review-qehgji38/result.json', 4, True),
    ('artifacts/engine-functional/N08/studio-compositor-workbench/run-xTlyb6/result.json', 1, False),
    ('artifacts/engine-functional/N08/studio-editor-capacity/run-uvU31Z/result.json', 1, False),
    ('artifacts/engine-functional/N08/studio-bounded-observer/run-CTkCsn/result.json', 1, False),
    ('artifacts/engine-functional/N08/studio-observer-async-workbench/run-wcQCFR/result.json', 1, False)]:
    p = ROOT/relative; d = bind(p)
    assert d['status'] == 'PASS' and len(d['cases']) == count and all(c['status'] == 'PASS' for c in d['cases'])
    assert d['failures'] == d['skips'] == d['changedInputs'] == []
    verify(d['hashes'], historical_ok); verify(d.get('artifactHashes', {}), historical_ok)
    checks.append(dict(path=str(p), cases=count))
screenshots = []
for name in ['one-inline-boundary', 'sixteen-medium-files', 'two-large-complete-files']:
    p = ROOT/'artifacts/engine-product/N08/editor-capacity/run-NMaWpZ'/f'{name}.png'
    hashes[str(p)] = sha(p); screenshots.append(str(p))
for p in [Path(__file__), baseline_path, ROOT/'docs/development/contracts/N08-STUDIO-COMPOSITOR-CAPACITY.json']:
    hashes[str(p.resolve())] = sha(p)
out = Path(tempfile.mkdtemp(prefix='compositor-integration-', dir=ROOT/'artifacts/engine-product/N08'))/'result.json'
out.write_text(json.dumps(dict(identity='compositor-integration/1', status='INTEGRATED_STUDIO_NUMERIC_PENDING', qualification='NOT_RUN',
    candidate=str(new_path), checks=checks, controlNumeric=str(numeric_path), controlEvidenceReused=True, newControlCapture=False,
    changedBundles=changed, unchangedBundleCount=len(old_bins)-len(changed), historicalSourceBindings=historical,
    visualReview=dict(screenshots=screenshots, observation='All three actual review dialogs retain visible file list, content viewport, confirmation and approval controls; no overlap or clipping of action controls observed.'),
    hashes=hashes, limitations=['Native MCP evidence reuse is restricted to unchanged executable/runtime/fixture bytes. Studio main is separately exercised and requires a new numeric matrix.',
    'Copied plan/checklist documents changed; executable MCP and worker bundles did not. Historical source snapshots preserve the exact old main rather than pretending its source hash remains current.',
    'Earlier numeric, collection and reviewer failures remain retained. No whole-profile, frame-time, input or long-run qualification.']), indent=2), encoding='utf8')
print(json.dumps(dict(result=str(out), status='INTEGRATED_STUDIO_NUMERIC_PENDING')))
