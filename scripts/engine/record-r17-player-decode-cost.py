import copy
import hashlib
import json
import math
import re
import tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'artifacts/engine-functional/r17-player-decode-cost'
bindings = {}


def read(path):
    return json.loads((ROOT / path).read_text(encoding='utf-8-sig'))


def bind(path, expected=None):
    path = (ROOT / path).resolve()
    with path.open('rb') as stream:
        digest = hashlib.file_digest(stream, 'sha256').hexdigest()
    assert expected is None or expected == digest, str(path)
    bindings[str(path)] = digest
    return digest


def many(items):
    with ThreadPoolExecutor(max_workers=4) as pool:
        list(pool.map(lambda item: bind(*item), items))


ep = BASE / 'executions.json'
e = read(ep)
bind(ep)
gates = {}
for key in ['baseline', 'current', 'selection', 'regressions', 'guard']:
    path = ROOT / e[key]['path']
    gate = read(path)
    bind(path)
    if key == 'baseline':
        many((path.parent / gate['sourceSnapshots'][p], h) for p, h in gate['hashes'].items())
    else:
        many(gate['hashes'].items())
    many(gate.get('artifacts', {}).items())
    if key not in ['baseline', 'guard']:
        bind(gate['binary'], gate['binarySha256'])
    assert e[key]['exitCode'] == (1 if key == 'baseline' else 0)
    gates[key] = gate

old, current = gates['baseline'], gates['current']
assert old['status'] == 'FAIL' and current['status'] == 'PASS'
assert len(old['cases']) == len(current['cases']) == 7
assert old['binarySha256'] == e['baselineBinary']['sha256']
assert e['baselineBinary']['retainedExecutable'] is None
for name in ['scripts/engine/check-r17-player-decode-cost.py', 'docs/design/R17-PLAYER-RESOURCE-DECODE-COST-v1.json']:
    bind(name, old['hashes'][str((ROOT / name).resolve())])


def validate(report, resource):
    assert report['format'] == 'native-player-resource-decode-cost/1'
    assert report['maxRecords'] == 256 and report['maxReturnedBytes'] == 524288
    assert len(report['records']) <= 256
    assert isinstance(report['droppedRecords'], int) and report['droppedRecords'] >= 0
    assert isinstance(report['inFlightRecords'], int) and report['inFlightRecords'] >= 0
    assert report['complete'] == (report['droppedRecords'] == report['inFlightRecords'] == 0)
    assert len(json.dumps(report, ensure_ascii=False, separators=(',', ':')).encode()) <= 524288
    for row in report['records']:
        assert row['resource'] == resource
        assert row['phase'] in ['audio-decode', 'model-image-decode', 'sprite-image-decode', 'glb-decode', 'obj-decode']
        assert math.isfinite(row['elapsedMs']) and row['elapsedMs'] >= 0
        assert isinstance(row['inputBytes'], int) and row['inputBytes'] >= 0
        assert isinstance(row['nestingDepth'], int) and row['nestingDepth'] >= 0
        assert row['inputRelation'] == ('resource' if row['nestingDepth'] == 0 else 'embedded-in-resource')
        if row['succeeded']:
            assert row['panicked'] is False and row['errorCode'] is None
            assert isinstance(row['outputPayloadBytes'], int) and row['outputPayloadBytes'] >= 0
            assert isinstance(row['elementCount'], int) and row['elementCount'] >= 0
        else:
            assert row['outputPayloadBytes'] is None and row['elementCount'] is None
            assert row['errorCode'] is None or re.fullmatch('[A-Z0-9_]{1,128}', row['errorCode'])


success = failure = 0
for before, after in zip(old['cases'], current['cases']):
    assert before['status'] == 'FAIL' and after['status'] == 'PASS'
    for field in ['id', 'args', 'metadata', 'expectedPhase', 'expectedSuccess']:
        assert before[field] == after[field]
    assert bind(before['source']) == bind(after['source'], after['metadata']['sha256'])
    assert before['plain'] == after['plain']
    report = json.loads(after['selected']['stdout'])
    assert report == after['report']
    assert report['version'] == 'native-resource-decode-inspection/1'
    assert report['qualification'] == 'NOT_EVALUATED'
    assert report['succeeded'] == after['expectedSuccess']
    assert after['selected']['exitCode'] == after['plain']['exitCode'] == (0 if report['succeeded'] else 1)
    assert after['selected']['stderr'] == after['plain']['stderr']
    if report['succeeded']:
        assert report['inspection'] == json.loads(after['plain']['stdout'])
        assert report['error'] is None
        assert 'version' not in json.loads(before['selected']['stdout'])
    else:
        assert report['inspection'] is None and report['error']
        assert after['plain']['stderr'] == '[player] ' + report['error'] + '\n'
        assert before['selected'] == before['plain']
    cost = report['cost']
    validate(cost, after['metadata'])
    assert cost['complete'] and cost['inFlightRecords'] == cost['droppedRecords'] == 0
    rows = cost['records']
    parent = rows[-1]
    assert parent['phase'] == after['expectedPhase'] and parent['nestingDepth'] == 0
    assert parent['inputBytes'] == Path(after['source']).stat().st_size
    assert len(rows) == (2 if after['id'] == 'glb' else 1)
    if after['id'] == 'glb':
        child = rows[0]
        assert child['phase'] == 'model-image-decode' and child['nestingDepth'] == 1
        assert parent['elapsedMs'] >= child['elapsedMs']
        assert child['elementCount'] == 2 and child['outputPayloadBytes'] == 8
        assert parent['elementCount'] == 3 and parent['outputPayloadBytes'] > 8
    elif after['id'] == 'audio':
        assert parent['elementCount'] == 8 and parent['outputPayloadBytes'] == 32
    elif after['expectedSuccess']:
        assert parent['elementCount'] == 2 and parent['outputPayloadBytes'] == 8
    for row in rows:
        assert row['succeeded'] == report['succeeded'] and not row['panicked']
        success += int(row['succeeded'])
        failure += int(not row['succeeded'])
assert (success, failure) == (5, 3)

selection = gates['selection']
assert selection['status'] == 'PASS' and len(selection['cases']) == 17
assert len({row['id'] for row in selection['cases']}) == 17
for row in selection['cases']:
    assert row['exitCode'] == 1 and row['stdout'] == ''
    assert row['expected'] in ['RESOURCE_DECODE_COST_SELECTION', 'RESOURCE_DECODE_COST_HASH_MISMATCH']
    assert row['stderr'] == '[player] ' + row['expected'] + '\n'

unit = ROOT / e['unit']['log']
bind(unit)
log = unit.read_text(encoding='utf-8-sig')
names = re.findall(r'^test (resource_decode_cost::tests::\S+) \.\.\. ok$', log, re.M)
assert len(names) == len(set(names)) == 8
assert 'test result: ok. 8 passed; 0 failed; 0 ignored; 0 measured; 416 filtered out;' in log
assert e['unit']['exitCode'] == e['build']['exitCode'] == 0
bind(e['build']['log'])
assert 'Finished `dev` profile' in (ROOT / e['build']['log']).read_text(encoding='utf-8-sig')
correction = read(e['unitInitial']['fixtureCorrection'])
bind(e['unitInitial']['fixtureCorrection'])
bind(correction['originalTestSource'], correction['originalTestSourceSha256'])
assert correction['originalOutcome'] == dict(passed=5, failed=2, ignored=0, filtered=416)
assert len(correction['failedTests']) == 2 and e['unitInitial']['exitCode'] == 101

reg = gates['regressions']
assert reg['status'] == 'SCOPED_PASS_WITH_EXPLICIT_UNRUN_IGNORES' and len(reg['cases']) == 7
passed = ignored = 0
unrun = []
for case in reg['cases']:
    assert case['exitCode'] == 0 and case['summary']['failed'] == 0
    text = Path(case['log']).read_text(encoding='utf-8-sig')
    parsed = re.findall(r'^test (\S+) \.\.\. (.+)$', text, re.M)
    assert [list(pair) for pair in parsed] == case['cases']
    p = sum(outcome == 'ok' for _, outcome in parsed)
    i = sum(outcome.startswith('ignored') for _, outcome in parsed)
    assert p == case['summary']['passed'] and i == case['summary']['ignored']
    passed += p
    ignored += i
    unrun.extend(name for name, outcome in parsed if outcome.startswith('ignored'))
assert (passed, ignored) == (30, 3)
cache = reg['cases'][-1]
assert '--ignored' in cache['flags'] and cache['summary']['passed'] == 1 and cache['summary']['ignored'] == 0

identities = read(e['originalTests'])
bind(e['originalTests'])
old_dir = (ROOT / e['baseline']['path']).parent
for module in identities['modules']:
    path = module['path']
    a = Path(path).read_text(encoding='utf-8').split('#[cfg(test)]\nmod tests {', 1)[1]
    b = (old_dir / old['sourceSnapshots'][path]).read_text(encoding='utf-8').split('#[cfg(test)]\nmod tests {', 1)[1]
    assert a == b
    # Identity inventory hashes the full cfg(test) suffix, with normalized newlines.
    assert hashlib.sha256(('#[cfg(test)]\nmod tests {' + a).encode()).hexdigest() == module['normalizedSha256']
    assert a.count('#[test]') == module['testAttributes']

guard = gates['guard']
assert guard['status'] == 'PASS' and len(guard['cases']) == 4
assert guard['failures'] == guard['skips'] == guard['changedInputs'] == []
bind(e['nativeSources'])
many(read(e['nativeSources']).items())

controls = []
good = current['cases'][0]['report']['cost']
bad = current['cases'][-1]['report']['cost']
for name, source, metadata, mutate in [
    ('hidden-inflight', good, current['cases'][0]['metadata'], lambda r: r.update(inFlightRecords=1)),
    ('invented-failure-bytes', bad, current['cases'][-1]['metadata'], lambda r: r['records'][0].update(outputPayloadBytes=0)),
    ('wrong-owner', good, current['cases'][0]['metadata'], lambda r: r['records'][0]['resource'].update(id='resource:other')),
    ('inflated-budget', good, current['cases'][0]['metadata'], lambda r: r.update(maxReturnedBytes=1048576)),
]:
    corrupted = copy.deepcopy(source)
    mutate(corrupted)
    try:
        validate(corrupted, metadata)
    except AssertionError:
        controls.append(name)
    else:
        raise AssertionError(name)

changes = ['crates/player/src/' + name + '.rs' for name in ['resource_decode_cost', 'audio_inspection', 'model_image_inspection', 'static_glb', 'main']]
bind('crates/player/src/resource_decode_cost_tests.rs')
bind(__file__)
result = dict(
    identity='r17-player-resource-decode-cost-record/1', status='SCOPED_PLAYER_INTERNAL_DECODE_IMPLEMENTED',
    executions=str(ep), baseline=e['baseline']['path'], current=e['current']['path'],
    baselineFailures=7, inspectionCases=7, successfulDecodeRows=success, failedDecodeRows=failure,
    selectionRejections=17, unitTests=8, originalRegressionPasses=30, originalRegressionIgnores=unrun,
    dependencyGuardCases=4, productChanges={p: bind(p) for p in changes},
    currentArtifacts={gates[k]['binary']: gates[k]['binarySha256'] for k in ['current', 'regressions']},
    bindings=bindings, corruptionControls=controls,
    scope='Caller-owned synchronous Player decoder observation, real audio/RGBA/sprite/GLB/OBJ hooks and device-free versioned stdin delivery. Full GLB inclusive time contains nested image time; rows cannot be added blindly.',
    limitations=[
        'Ordinary window and background audio workers do not select/propagate this observer yet. Ordinary native-cost-observation/1 resource-decode remains unavailable pending new versioned host/compiler delivery.',
        'Audio measurement includes codec probing, PCM conversion/validation and synchronous sample visitor, not pure codec CPU. Output payload lengths are not heap allocation/capacity or GPU residency.',
        'CLI covers audio, model/UI image and textured GLB success plus three actual decode failures. OBJ/sprite, panic, in-flight and thread ownership, cache and limits are targeted Rust tests, not device/GUI observations.',
        'Three original GPU/export/package fixture ignores remain unexecuted and unaccepted. Cache fixture test was explicitly run against a neutral GLB.',
        'Initial two new unit tests failed on a fixture missing explicit material; preserved original source and failure tool evidence, corrected fixture without relaxing production admission.',
        'Baseline executable hash was verified stable during actual calls; old executable bytes were not retained. Pre-edit sources, exact input fixtures and raw outputs are retained.',
        'No GPU/backend timing, observer overhead, whole-memory, GUI/device or performance qualification.'
    ], qualification='NOT_RUN', formalAdmission=False, formalProgress='33/48')
out = Path(tempfile.mkdtemp(prefix='record-', dir=BASE)) / 'record.json'
out.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
print(json.dumps(dict(path=str(out), sha256=hashlib.sha256(out.read_bytes()).hexdigest(), bindings=len(bindings), controls=len(controls))))
