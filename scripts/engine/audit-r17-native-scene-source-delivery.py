"""Independently inspect indexed package bytes and scoped delivery evidence."""
import copy
import hashlib
import json
from pathlib import Path
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parents[2]
BASE = 'artifacts/engine-functional/r17-native-scene-source-delivery'


def read(p): return json.loads((ROOT / p).read_text(encoding='utf-8'))
def sha(p):
    with (ROOT / p).open('rb') as f: return hashlib.file_digest(f, 'sha256').hexdigest()
def ref(p): return {'path': str(p).replace('\\', '/'), 'sha256': sha(p)}


paths = {
    'baseline': 'artifacts/engine-functional/R17/native-scene-source-delivery/run-6FI8GU/result.json',
    'delivery': 'artifacts/engine-functional/R17/native-scene-source-delivery/run-TS7JZW/result.json',
    'preview': 'artifacts/engine-functional/R17/native-scene-source-preview/run-DhtGoH/result.json',
    'budget': 'artifacts/engine-functional/R17/native-scene-source-budget/run-Fqprnd/result.json',
    'budgetSamplerFailure': 'artifacts/engine-functional/R17/native-scene-source-budget/run-fOguwn/result.json',
    'builds': 'artifacts/engine-functional/R17/game-build-phases/run-bDEZX1/result.json',
    'compatibilityFailure': 'artifacts/engine-functional/R17/scene-source-compiler-compatibility/run-XEnOnk/result.json',
    'guard': 'artifacts/r10-architecture/P68-01/run-lOMXwg/result.json',
    'player': BASE + '/player-regression-vsb755td/record.json',
    'assertions': BASE + '/assertion-review-v2iShI/record.json',
    'preimplementation': BASE + '/preimplementation-dvo4_oce/record.json',
    'buildObservations': 'artifacts/engine-functional/r17-game-build-phases/run-PHTSlB/observations.json',
    'deliveryObservations': BASE + '/run-Vh1CZS/observations.json',
}
data = {k: read(p) for k, p in paths.items()}
bindings = {p: sha(p) for p in paths.values()}


def bind(p, expected=None):
    actual = sha(p)
    assert expected is None or actual == expected, p
    bindings[str(p)] = actual
    return actual


for name, count in [('delivery', 7), ('preview', 3), ('budget', 2), ('builds', 4), ('guard', 4)]:
    gate = data[name]
    assert gate['status'] == 'PASS' and len(gate['cases']) == count, name
    assert all(c['status'] == 'PASS' for c in gate['cases']), name
    assert not gate['failures'] and not gate['skips'] and not gate['changedInputs'], name
    for field in ['hashes', 'artifactHashes']:
        for p, h in gate.get(field, {}).items(): bind(p, h)
for name, count in [('baseline', 7), ('budgetSamplerFailure', 2), ('compatibilityFailure', 3)]:
    gate = data[name]
    assert gate['status'] == 'FAIL' and len(gate['failures']) == count, name
    assert not gate['skips'] and not gate['changedInputs'], name
assert [c['id'] for c in data['baseline']['cases']] == [c['id'] for c in data['delivery']['cases']]
assert [c['id'] for c in data['budgetSamplerFailure']['cases']] == [c['id'] for c in data['budget']['cases']]
assert all('source_index' in c['error'] for c in data['compatibilityFailure']['failures'])
for row in data['assertions']['rows']:
    bind(row['before'], row['beforeSha256']); bind(row['current'], row['currentSha256'])
    assert row['preserved'] <= row['currentCount']
player = data['player']
assert len(player['cases']) == 474 and len(player['newCases']) == 6
assert sum(c['status'] == 'ok' for c in player['cases']) == 355
assert sum(c['status'].startswith('ignored') for c in player['cases']) == 119
assert player['preservedOriginalCases'] == 468 and player['terminalToolExit'] == 0
for field in ['before', 'testExecutable', 'log']:
    bind(player[field]['path'], player[field]['sha256'])
for p, h in player['hashes'].items(): bind(p, h)


def expected_index(root, path='scenes/main.game.json'):
    p = Path(root) / path
    return {'format': 'native-scene-source-index/1', 'entries': [{
        'selection': None, 'sceneId': read(p)['id'], 'path': path, 'sourceSha256': bind(p)}]}


# Inspect all ZIP members, not merely the outer digest or reported file list.
zip_rows = []
builds = [r for r in data['buildObservations'] if 'report' in r]
assert len(builds) == 12
assert len([r for r in data['buildObservations'] if 'failure' in r]) == 12
paired = {}
for row in builds:
    report = row['report']; root = Path(row['root']); output = Path(report['outputDirectory'])
    assert row['sourceBefore'] == row['sourceAfter']
    for p, h in row['sourceAfter'].items(): bind(root / p, h)
    bind(report['zipPath'], report['zipSha256'])
    prefix = Path(report['zipPath']).stem + '/'
    files = {**report['files'], 'BUILD-MANIFEST.json': bind(output / 'BUILD-MANIFEST.json')}
    assert report['files'][report['executable']] == sha('target/debug/ai-game-player.exe')
    with zipfile.ZipFile(report['zipPath']) as archive:
        members = [i.filename for i in archive.infolist() if not i.is_dir()]
        assert len(members) == len(set(members)) == len(files)
        assert set(members) == {prefix + p for p in files}
        for p, h in files.items():
            bind(output / p, h)
            with archive.open(prefix + p) as stream:
                assert hashlib.file_digest(stream, 'sha256').hexdigest() == h, p
        payload = json.loads(archive.read(prefix + 'game/player-package.json'))
    index = expected_index(root)
    assert payload['runtime']['native']['source_index'] == index
    # The two observation modes must deliver the same player payload.
    key = (index['entries'][0]['sourceSha256'], row['profile'])
    paired.setdefault(key, []).append(report['files']['game/player-package.json'])
    zip_rows.append({'zip': ref(report['zipPath']), 'members': len(files), 'sourceIndex': index})
assert len(paired) == 6 and all(len(v) == 2 and v[0] == v[1] for v in paired.values())

# Old exact-package failures remain failures. A separate oracle permits only
# the newly frozen metadata extension and checks every old field unchanged.
compatibility = []
fixtures = read('artifacts/r10-architecture/compiler-before/fixtures.json')
rows = [r for r in data['deliveryObservations']['rows'] if r['id'] == 'offline']
assert len(fixtures) == len(rows) == 3
for fixture in fixtures:
    row = next(r for r in rows if r['preset'] == fixture['preset'])
    previous = read(fixture['baseline'])['package']['payload']
    expected = copy.deepcopy(previous)
    index = expected_index(fixture['root'], fixture['manifest']['entry']['scene'])
    assert 'source_index' not in expected['runtime']['native']
    expected['runtime']['native']['source_index'] = index
    assert read(row['pkg']) == expected and row['index'] == index
    assert row['exit'] == 0
    compatibility.append({'preset': fixture['preset'], 'before': ref(fixture['baseline']), 'current': ref(row['pkg']), 'onlyAdded': 'runtime.native.source_index'})

status = read('docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json')
cold_ref = status['currentColdBuildTail']['fullMatrixAudit']
bind(cold_ref['path'], cold_ref['sha256'])
cold = read(cold_ref['path'])
for p, h in cold['protected'].items(): bind(p, h)
audit = {
    'identity': 'r17-native-scene-source-delivery-audit/1',
    'status': 'SCOPED_SOURCE_INDEX_DELIVERY_AND_PLAYER_LIFETIME_VERIFIED',
    'references': {k: ref(p) for k, p in paths.items()}, 'hashes': bindings,
    'zipInspection': zip_rows, 'payloadEquivalentPairs': 6, 'metadataOnlyCompatibility': compatibility,
    'player': {'passed': 355, 'ignoredUnaccepted': 119, 'failed': 0, 'preservedOriginalCases': 468, 'newPassed': 6},
    'preservedFailures': 'Missing/rejected-index baseline0/7, first budget sampler0/2 and original package equality0/3 remain immutable. Existing P65-02 type/schema failures remain unresolved. Old assertions are retained; metadata-only compatibility is a separate oracle.',
    'terminalToolVerification': [
        {'command': 'npx tsc --noEmit', 'exitCode': 0, 'toolChunk': 'd78cec'},
        {'command': 'selected compiler/helper/delivery/preview/budget oxlint', 'exitCode': 0, 'toolChunk': 'a7c4bc'},
        {'command': 'strengthened delivery checker oxlint', 'exitCode': 0, 'toolChunk': '328178'},
        {'command': 'cargo build --locked -p ai-game-player --bin ai-game-player', 'exitCode': 0, 'toolChunk': 'c09016'}],
    'terminalToolVerificationScope': 'Transcribed tool receipts; source-bound case reports and ZIP inspection provide the independent artifact evidence.',
    'limits': 'Compiler-declared source address only, not raw-source proof in offline Player, GPU upload event/field/Tick attribution, GUI navigation or installed-host delivery. Budget boundaries include isolated synthetic arithmetic, not valid full runtime capacity qualification. Older cold matrix remains bound to its earlier source/binary revision; current performance is NOT_RUN.',
    'protected': cold['protected'], 'scriptSha256': sha(Path(__file__).resolve()),
    'qualification': 'NOT_RUN', 'formalAdmission': False,
}
out = Path(tempfile.mkdtemp(prefix='audit-', dir=ROOT / BASE)) / 'record.json'
out.write_bytes((json.dumps(audit, ensure_ascii=False, indent=2) + '\n').encode())
print(json.dumps({'audit': ref(out.relative_to(ROOT)), 'zips': len(zip_rows), 'status': audit['status']}))
