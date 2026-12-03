"""Audit six real host source/resource revision journeys, with no round promotion."""
import copy
import hashlib
import json
from pathlib import Path
import tempfile
import sys


def read(path):
    return json.loads(Path(path).read_text(encoding='utf-8'))


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


bindings = {}


def bind(path, expected=None):
    actual = sha(path)
    if expected is not None:
        assert actual == expected, str(path)
    bindings[str(Path(path).resolve())] = actual


selection = read(sys.argv[1]) if len(sys.argv) == 2 else None
if selection:
    assert selection['identity'] == 'r17-runtime-revision-current-runs/1'
    bind(sys.argv[1])
path = selection['gate'] if selection else 'artifacts/engine-functional/R17/P89-01-runtime-revision-integration/run-v72B0p/result.json'
baseline_path = 'artifacts/engine-functional/R17/P89-01-runtime-revision-integration/run-LzLZ2S/result.json'
static_path = 'artifacts/engine-functional/r17-runtime-revision-verification/run-cmzf0za2/result.json'
profile_path = selection['profile'] if selection else 'docs/testing/R17-RUNTIME-REVISION-INTEGRATION-v1.json'
gate, baseline, static, profile = map(read, [path, baseline_path, static_path, profile_path])
fixture = read(profile['fixture'])
raw = [read(p) for p in gate['artifactHashes'] if p.endswith('-observations.json')]


def guard(state):
    return [state['sessionId'], state['generation'], state['tick']]


def check(g, rows):
    assert g['status'] == 'PASS' and len(g['cases']) == len(rows) == 6
    assert all(c['status'] == 'PASS' for c in g['cases'])
    assert not g['failures'] and not g['skips'] and not g['changedInputs'] and g['qualification'] == 'NOT_RUN'
    assert {(r['preset'], r['host']) for r in rows} == {(p, h) for p in profile['presets'] for h in ['studio', 'mcp']}
    for r in rows:
        assert not r.get('error') and r['closed'] is True and r['stopped']['status'] == 'stopped'
        assert r['qualification'] == 'NOT_RUN' and r['formalAdmission'] is False
        seed = next(s for s in fixture['presets'] if s['preset'] == r['preset'])
        assert r['before'] == r['after'] == seed['sourceHashes']
        assert r['documentationExcluded'] is True
        assert r['first']['status'] == r['preflightPreserved']['status'] == 'paused'
        assert guard(r['first']) == guard(r['preflightPreserved']) and r['first']['tick'] == 1
        assert r['failedOwner']['status'] == 'failed' and 'sessionId' not in r['failedOwner'] and r['failedOwner']['observation'] is None
        assert len({r['first']['sessionId'], r['recovered']['sessionId'], r['revised']['sessionId'], r['finalTrace']['sessionId']}) == 4
        assert r['initialTrace']['observation']['components'] == r['finalTrace']['observation']['components']
        assert r['finalTrace']['tick'] == 1 and r['originalLogSha256'] == r['finalLogSha256']
        ui = next(c for c in r['revisedTrace']['observation']['components'] if c['key']['component'] == 'fixture:ui-state')
        assert ui['component']['value']['text'] == 'Revised neutral'
        errors = [q for q in r['requests'] if q['error']]
        assert len(errors) == 7
        codes = [q['result']['code'] for q in errors]
        assert codes.count('NATIVE_INPUT_LOG_REVISION_CONFLICT') == 4
        assert codes.count('NATIVE_RESOURCE_HASH_MISMATCH') == 2
        assert codes.count('RUNTIME_CHECKPOINT_CONFLICT') == 1
        restart_errors = [q for q in errors if q['command'] == 'runtime.restart']
        assert [q['args']['recordInputs'] for q in restart_errors] == [True, False]
        logs = [q['result'] for q in r['requests'] if q['command'] == 'runtime.export_input_log' and not q['error']]
        assert len(logs) == 3 and all(l['inputLogId'] == r['originalLog']['inputLogId'] for l in logs)
        assert all(l['ticks'] == 1 and l['inputs'] == 0 and l['fullHistoryRetained'] == 0 for l in logs)
    for p in profile['presets']:
        a, b = [r for r in rows if r['preset'] == p]
        assert a['initialTrace']['observation']['components'] == b['initialTrace']['observation']['components']
        assert a['revisedTrace']['observation']['components'] == b['revisedTrace']['observation']['components']
        assert a['originalLog']['inputLogId'] == b['originalLog']['inputLogId']


check(gate, raw)
for p in [path, baseline_path, static_path, profile_path]:
    bind(p)
for field in ['hashes', 'artifactHashes']:
    for p, h in gate[field].items():
        bind(p, h)
assert baseline['status'] == 'FAIL' and len(baseline['failures']) == 6 and not baseline['skips']
assert all('Cannot read properties of undefined' in c['error'] for c in baseline['failures'])
actor = next(p for p in baseline['hashes'] if Path(p).name == 'check-r17-runtime-revision-integration.mjs')
snapshot = Path(baseline_path).parent / 'actor-before.mjs'
bind(snapshot, baseline['hashes'][actor])
for p, h in baseline['artifactHashes'].items():
    bind(p, h)
assert static['status'] == 'PASS' and len(static['checks']) == 2 and all(c['exitCode'] == 0 for c in static['checks'])
if not selection:
    for p, h in static['sources'].items():
        bind(p, h)
else:
    # Historical static evidence is retained, not promoted to current source validation.
    previous = read(profile['previousProfile']['path'])
    for key, value in previous.items():
        if key not in ['identity', 'preparedDelivery']:
            assert profile[key] == value, key
    bind(profile['previousProfile']['path'], profile['previousProfile']['sha256'])
    bind(profile['originalActorSnapshot']['path'], profile['originalActorSnapshot']['sha256'])
    original = Path(profile['originalActorSnapshot']['path']).read_text(encoding='utf-8')
    current = Path('scripts/engine/check-r17-runtime-revision-integration.mjs').read_text(encoding='utf-8')
    assert current.replace("process.argv[2] ?? 'docs/testing/R17-RUNTIME-REVISION-INTEGRATION-v1.json'", "'docs/testing/R17-RUNTIME-REVISION-INTEGRATION-v1.json'") == original
prepared = read(profile['preparedDelivery'])
for field in ['sources', 'copied', 'hashes']:
    for p, h in prepared[field].items():
        bind(p, h)
for r in raw:
    for p, h in r['after'].items():
        bind(Path(r['root']) / p, h)
    bind(r['logPath'], r['originalLogSha256'])
    audio = bytearray((Path(r['root']) / 'assets/neutral-tone.wav').read_bytes())
    audio[44] ^= 1
    assert hashlib.sha256(audio).hexdigest() == r['changedAudioSha256']
    log = read(r['logPath'])
    assert log['recipe']['seed'] == 1701 and log['recipe']['ticks'] == 1 and log['recipe']['inputs'] == []
controls = []


def damage(name, fn):
    g, rows = copy.deepcopy((gate, raw))
    fn(g, rows)
    try:
        check(g, rows)
    except (AssertionError, KeyError):
        controls.append({'id': name, 'rejected': True})
        return
    raise AssertionError('Accepted damaged evidence: ' + name)


damage('missing-host', lambda g, rows: rows.pop())
damage('preflight-retired-old-owner', lambda g, rows: rows[0]['preflightPreserved'].update(sessionId='session:wrong'))
damage('failed-restart-retained-owner', lambda g, rows: rows[0]['failedOwner'].update(sessionId='session:old'))
damage('stale-components-after-restart', lambda g, rows: rows[0]['revisedTrace']['observation']['components'][0]['component']['value'].update(text='Neutral'))
damage('source-not-restored', lambda g, rows: rows[0]['after'].update({'AGENTS.md': '0' * 64}))
damage('old-log-overwritten', lambda g, rows: rows[0].update(finalLogSha256='0' * 64))
damage('unconfirmed-close', lambda g, rows: rows[0].update(closed=False))
damage('hidden-skip', lambda g, rows: g['skips'].append('required'))
damage('fabricated-qualification', lambda g, rows: g.update(qualification='PASS'))
bind(__file__)
base = Path('artifacts/engine-functional/r17-runtime-revision-record')
base.mkdir(exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='record-', dir=base))
result = {
    'identity': profile['identity'], 'status': 'PASS_SCOPED_TWO_HOST_REVISION_BOUNDARIES',
    'receipts': {'current': path, 'testProjectionFailure': baseline_path, 'static': static_path},
    'scopedChecks': 6, 'negativeControls': controls,
    'coverage': {'presets': 3, 'hosts': 2, 'successfulSessions': 24, 'preflightResourceRefusalsPreservingOldSession': 6, 'failedRestartRetiredOwners': 6, 'recordingRevisionRefusals': 24, 'oldGuardRefusals': 6, 'exactSourceAndRecipeRestorations': 6},
    'actorCorrection': 'First six cases reached the real native revised observation but expected editor component.data; native RecordValue uses component.value. Original FAIL and exact actor bytes preserved; corrected only this projection field.',
    'dimensions': profile['dimensions'], 'productChanges': [], 'qualification': 'NOT_RUN', 'formalAdmission': False,
    'limitations': ['Not hot reload, GUI pixels, actual audio-device output, decode/GPU retirement, performance or full P89 qualification.', 'Current sessions retain committed loaded source until explicit restart; preflight refusal is distinct from owner retirement.'],
    'formalProgress': '33/48; R16 3/6; R17 0/6', 'bindings': bindings,
    'staticEvidenceScope': 'HISTORICAL_ONLY_CURRENT_ACTOR_AND_CLOSURE_EXECUTED' if selection else 'ORIGINAL_STATIC_SOURCES_VERIFIED',
}
(out / 'record.json').write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
print(json.dumps({'path': str(out / 'record.json'), 'sha256': sha(out / 'record.json'), 'checks': 6, 'negativeControls': len(controls), 'bindings': len(bindings)}))
