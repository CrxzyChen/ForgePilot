"""Audit an experimental preload against unchanged complete-workload assertions."""
import hashlib
import json
from pathlib import Path
import sys
import tempfile
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
bindings = {}


def bind(path, expected=None):
    p = ROOT / path
    with p.open('rb') as stream:
        h = hashlib.file_digest(stream, 'sha256').hexdigest()
    assert expected is None or h == expected, str(p)
    bindings[str(p)] = h
    return p


def read(path):
    return json.loads(bind(path).read_text(encoding='utf8'))


g = read(sys.argv[1])
assert len(g['cases']) == 2 and g['cases'][0]['status'] == 'PASS'
assert g['changedInputs'] == g['skips'] == []
for p, h in (g['hashes'] | g['artifactHashes']).items():
    bind(p, h)
folder = Path(g['cases'][0]['details']['output'])
spec = read(folder / 'specialization.json')
assert spec['productChange'] is False
for original, original_hash, candidate, candidate_hash, edits in [
    ('originalPath', 'originalSha256', 'candidateProbe', 'candidateProbeSha256', 'probeEdits'),
    ('relayPath', 'relaySha256', 'candidatePath', 'candidateSha256', 'moduleEdits'),
]:
    text = bind(spec[original], spec[original_hash]).read_bytes().decode('utf8')
    for edit in spec[edits]:
        assert text.count(edit['before']) == 1
        text = text.replace(edit['before'], edit['after'], 1)
    assert text == bind(spec[candidate], spec[candidate_hash]).read_bytes().decode('utf8')
candidate = bind(spec['candidatePath']).read_text(encoding='utf8')
mapping = read(folder / 'app/dist/electron/preload/preload.cjs.map')
matched = [text for name, text in zip(mapping['sources'], mapping['sourcesContent']) if name.endswith('/full-state-relay.ts')]
assert matched == [candidate]
source = read(spec['sourcePath'])
assert source['status'] == 'FAIL' and source['cases'][0]['status'] == 'PASS'
for p, h in (source['hashes'] | source['artifactHashes']).items():
    bind(p, h)
control = Path(source['cases'][0]['details']['receipt']).parent
assert read(folder / 'process.json')['exit'] == 0
raw = read(folder / 'workbench-result.json')
rows = read(folder / 'cycles.json')
assert raw['status'] == 'PASS' and raw['errors'] == []
assert raw['cycles'] == len(rows) == spec['count']
identities = set()
for i, r in enumerate(rows):
    assert r['cycle'] == i and r['completedFrames'] == len(r['frames']) == 120
    assert len({f['captureSha256'] for f in r['frames']}) == 120
    assert r['committedTicks'] == r['lastTick'] - r['firstTick'] >= 120
    assert all(f['dpi'] == [1, 1.5, 2][(i + (f['frame'] >= 60)) % 3] for f in r['frames'])
    assert r['audioReady']['liveCursors'] == 32 and r['audioReady']['decodes'] == (i + 1) * 4
    assert r['audioClosed']['starts'] == r['audioClosed']['stops'] == (i + 1) * 32
    assert r['audioClosed']['contexts'] == [] and r['audioClosed']['liveCursors'] == 0
    tree = r['afterCloseTree']
    identities.add((tree['rootPid'], tree['rootBirth']))
    assert tree['status'] == 'MEASURED' and tree['rssBytes'] == sum(p['rssBytes'] for p in tree['processes'])
    assert not tree['uncertainAncestry'] and not tree['rejectedAncestry']
    assert all(p['snapshotBirth'] == p['birthFileTime100ns'] for p in tree['processes'])
    assert not any(p['name'] in ['game-runtime.exe', 'ui-runtime-v2.exe', 'studio-host-clock.exe'] for p in tree['processes'])
assert len(identities) == 1
for dpi in [1, 1.5, 2]:
    pixels = []
    for root in [folder, control]:
        for kind in ['electron', 'cdp']:
            with Image.open(bind(root / f'capture-pair-{dpi}-{kind}.png')) as image:
                assert image.size == (int(200 * dpi), int(24 * dpi))
                pixels.append(image.convert('RGBA').tobytes())
    assert all(p == pixels[0] for p in pixels)
budget = read(folder / 'memory-budget.json')
growth = [(r['afterCloseTree']['rssBytes'] - rows[0]['afterCloseTree']['rssBytes']) / 1048576 for r in rows]
assert budget['growth'] == growth and budget['maxGrowthMiB'] == max(growth) and budget['finalGrowthMiB'] == growth[-1]
assert budget['maxCloseMs'] == max(r['closeMs'] for r in rows)
expected = 'PASS' if max(growth) <= 32 and budget['maxCloseMs'] <= 2000 else 'FAIL'
assert budget['status'] == g['status'] == g['cases'][1]['status'] == expected
assert len(g['failures']) == (0 if expected == 'PASS' else 1)
failed = ROOT / 'artifacts/engine-functional/r16-payload-reuse-workbench/run-YxGFd6'
failure = read(failed / 'pre-gate-failure.json')
# Original pre-gate note hashed normalized text before Windows newline writing.
failed_source = bind(failed / 'failed-driver.ts')
assert hashlib.sha256(failed_source.read_text(encoding='utf8').encode('utf8')).hexdigest() == failure['sourceSha256']
assert failure['productOrRuntimeExecuted'] is False
bind(__file__)
out = Path(tempfile.mkdtemp(prefix='evidence-', dir=folder.parent))
result = {'status': 'PASS', 'meaning': 'EVIDENCE_INTEGRITY_ONLY', 'receipt': sys.argv[1], 'cycles': len(rows),
          'frames': len(rows) * 120, 'ticks': sum(r['committedTicks'] for r in rows), 'audioPairs': len(rows) * 32,
          'memoryBudget': budget, 'staticPixels': 'EXACT_1_1.5_2_VS_CURRENT_CONTROL', 'hashes': bindings,
          'productAdopted': False, 'qualification': 'NOT_RUN',
          'limits': 'Exact isolated module/probe/build substitution and full workload only. Private experimental wire lacks production negative/alias admission. Original product long failure is unchanged.'}
(out / 'result.json').write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps({'output': str(out / 'result.json'), 'status': result['status'], 'cycles': len(rows), 'memoryBudget': budget}))
