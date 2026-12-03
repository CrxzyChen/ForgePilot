"""Bind actual rejection executions to their source and distinguish test layers."""
from collections import Counter
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import traceback

root = Path(__file__).resolve().parents[2]
config_path = root / 'docs/testing/R16-AUDIO-NEGATIVE-COVERAGE.json'
read = lambda path: json.loads(Path(path).read_text(encoding='utf8'))
config = read(config_path)
base = root / 'artifacts/engine-functional/r16-audio-negative-coverage'
base.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='evidence-', dir=base))
bindings, cache, cases = {}, {}, []
current = dict(config['originalReceipts'])
assert len(sys.argv) == 7, 'Pass current device, Studio host, compiler, output, public delivery and distinct-capacity receipts'
current.update(zip(['device', 'studioHost', 'compiler', 'output', 'publicDelivery'], sys.argv[1:6]))


def digest(path):
    path = Path(path).resolve()
    if path not in cache:
        value = hashlib.sha256()
        with path.open('rb') as stream:
            for chunk in iter(lambda: stream.read(1048576), b''):
                value.update(chunk)
        cache[path] = value.hexdigest()
    return cache[path]


def bind(path, expected=None):
    path = Path(path).resolve()
    actual = digest(path)
    assert expected is None or actual == expected, f'CHANGED_BINDING:{path}'
    assert str(path) not in bindings or bindings[str(path)] == actual
    bindings[str(path)] = actual


def details(key, identity):
    found = [c for c in receipts[key]['cases'] if c['id'] == identity]
    assert len(found) == 1 and found[0]['status'] == 'PASS', (key, identity)
    return found[0].get('details')


report = {'identity': config['identity'], 'status': 'FAIL', 'qualification': 'NOT_RUN',
          'formalCase': config['formalCase'], 'formalCaseStatus': 'NOT_RUN',
          'cases': cases, 'limits': config['limits']}
try:
    bind(config_path)
    bind(__file__)
    receipts = {}
    for key, path in current.items():
        bind(path)
        value = read(path)
        assert [c['id'] for c in value['cases']] == config['originalCaseIds'][key]
        assert value['skips'] == value['changedInputs'] == []
        expected = ['PASS'] * len(value['cases'])
        if key == 'compiler':
            expected[-1] = 'FAIL'
            assert value['status'] == 'FAIL' and len(value['failures']) == 1
        else:
            assert value['status'] == 'PASS' and value['failures'] == []
        assert [c['status'] for c in value['cases']] == expected
        for field in ['hashes', 'artifactHashes']:
            for label, sha in value[field].items():
                bind(label, sha)
        original = read(config['originalReceipts'][key])
        bind(config['originalReceipts'][key])
        scripts = [p for p in original['hashes'] if Path(p).resolve().parent == root / 'scripts/engine' and Path(p).name.startswith('check-r16-')]
        assert scripts
        for label in scripts:
            bind(label, original['hashes'][label])
        receipts[key] = value
    cases.append({'id': config['checks'][0], 'status': 'PASS', 'receipts': current,
                  'originalCounts': {k: len(v['cases']) for k, v in receipts.items()},
                  'compilerSuiteStatus': 'FAIL', 'originalTestSources': 'UNCHANGED'})

    command = ['node', '--input-type=module', '-e',
               'import {verifiedRustRegression} from "./scripts/r10/architecture-rust-regression.ts";'
               'const r=verifiedRustRegression();console.log(JSON.stringify({report:r.report,ignored:r.ignored.length}));']
    run = subprocess.run(command, cwd=root, capture_output=True, text=True, encoding='utf8', timeout=60)
    raw_path = out / 'rust-verification.json'
    raw_path.write_text(json.dumps({'command': command, 'exit': run.returncode,
                        'stdout': run.stdout, 'stderr': run.stderr}, indent=2), encoding='utf8')
    assert run.returncode == 0, run.stderr
    verified = json.loads(run.stdout)
    assert Path(verified['report']).resolve() == (root / config['currentRust']).resolve()
    rust = read(config['currentRust'])
    bind(config['currentRust'])
    assert rust['status'] == 'PASS' and rust['changedInputs'] == []
    for field in ['hashes', 'binaries']:
        for path, sha in rust[field].items():
            bind(path, sha)
    ledger = []
    for execution in rust['runs']:
        bind(execution['log'])
        assert execution['exit'] == 0
        raw = re.findall(r'^test (\S+) \.\.\. (.+)$', Path(execution['log']).read_text(encoding='utf8'), re.M)
        assert Counter(raw) == Counter((c['name'], c['status']) for c in execution['cases'])
        assert all(s['failed'] == s['filtered'] == 0 for s in execution['summaries'])
        ledger.extend(execution['cases'])
    assert len(ledger) == 1001 and sum(c['status'] == 'ok' for c in ledger) == 889
    assert sum(c['status'].startswith('ignored') for c in ledger) == verified['ignored'] == 112
    selected = [c for c in ledger if any(t in c['name'] for t in
                ['native_audio', 'audio_v2', 'audio_control', 'audio_device'])]
    assert all(c['status'] == 'ok' or c['status'].startswith('ignored') for c in selected)
    cases.append({'id': config['checks'][1], 'status': 'PASS', 'fullInventory': len(ledger),
                  'passed': 889, 'ignoredUnaccepted': 112, 'selectedAudioIdentities': selected,
                  'scope': 'Includes positive and negative tests; ignored identities are not accepted.'})

    def unit(name):
        found = [c for c in selected if c['name'] == name]
        assert len(found) == 1 and found[0]['status'] == 'ok', name
        return name

    categories = []
    missing = unit('native_audio_validation::tests::native_audio_decode_catalog_reuse_inactive_scenes_and_errors')
    wave = unit('audio::delivery_resources::tests::r16_actual_wave_aliases_decode_once_but_every_physical_path_is_verified')
    categories.append({'requirement': 'missing-or-corrupt-sound', 'rust': [missing, wave],
                       'scope': 'Shared reader unit includes removed file; current15 resource unit checks physical changed bytes. Not a physical output result.'})
    malformed = details('compiler', 'bounded-pcm-malformed-container-nonfinite-and-preallocation-budget')
    assert {'truncated', 'float-32-NaN', 'bad-extensible-guid'} <= set(malformed)
    faults = details('output', 'hash-metadata-nonfinite-and-shared-content-aliases')['outcomes']
    assert [f['kind'] for f in faults] == ['hash', 'metadata', 'nonfinite']
    for fault, code in zip(faults, ['NATIVE_AUDIO_RESOURCE_HASH', 'NATIVE_AUDIO_METADATA_MISMATCH', 'NATIVE_AUDIO_NONFINITE_PCM']):
        assert len(fault['diagnostics']) == 4 and all(d['code'] == code for d in fault['diagnostics'])
        assert fault['work']['starts'] == fault['work']['activeVoices'] == 0
    categories.append({'requirement': 'corrupt-resource-never-reported-playing', 'faults': faults,
                       'scope': 'Real reader/PCM with injected device; no acoustic assertion.'})
    limits = details('compiler', 'admit-exact-128-voices-32-buses-1024-semantic-clips')
    assert [limits[k] for k in ['voices', 'buses', 'clips']] == [128, 32, 1024]
    denied = details('compiler', 'exact-component-bindings-values-and-original-voice-clock-admission')
    assert denied['count'] == len(denied['cases']) == 35
    assert {'voice-count-129', 'bus-count-33'} <= set(denied['cases'])
    budget = details('compiler', 'actual-pcm-64MiB-per-clip-256MiB-aggregate-and-content-sharing')
    assert budget == {'exactAggregateBytes': 268435456, 'perClipBytes': 67108864,
                      'fifthDistinctRejected': True, 'fifthAliasAdmitted': True, 'overPerClipRejected': True}
    categories.append({'requirement': 'capacity', 'admittedSource': limits, 'pcmBudget': budget,
                       'denied': ['voice-count-129', 'bus-count-33'],
                       'limit': 'Original over-count vectors duplicate IDs; not isolated distinct129-voice execution proof. No128voice physical playback claim.'})
    cancelled = details('output', 'pending-decode-scene-exit-device-generation-and-dispose-no-resurrection')
    assert cancelled['rejectedOldCallbacks']
    assert all(cancelled['work'][k] == 0 for k in ['residentBytes', 'reservedBytes', 'activeVoices', 'queuedOperations', 'activeOperations', 'decodeLanes'])
    timeout = details('device', 'timeout-retains-lane-and-retires-late-activation')
    assert timeout == {'timeoutMs': 5000, 'queuedBound': 4, 'lateActivationPublished': False}
    categories.append({'requirement': 'cancel-and-retired-generation', 'studio': cancelled, 'timeout': timeout,
                       'rust': [unit('audio::device::tests::player_device_v2_cancelled_activation_cannot_publish_or_overlap'),
                                unit('audio::residency::tests::native_audio_residency_cancelled_job_cannot_publish_to_new_catalog')]})
    details('studioHost', 'no-default-no-fallback-explicit-identity')
    details('studioHost', 'failed-close-retains-owner-blocks-project-until-explicit-retry')
    loss = details('device', 'web-adapter-context-loss-sink-change-and-failed-retirement')
    assert loss['noInvisibleFallback'] and loss['failedCloseRetried'] and loss['nativeEventSemanticsInjected']
    categories.append({'requirement': 'unavailable-device-and-failed-retirement', 'studio': loss,
                       'rust': [unit('audio::device_session::tests::player_audio_app_no_default_is_observable_and_explicit_selection_works'),
                                unit('audio::device::tests::player_device_v2_retirement_failure_retains_owner_and_close_can_retry')],
                       'scope': 'Both host state machines with injected backend; no physical A-B-A switching.'})
    distinct_path = Path(sys.argv[6])
    bind(distinct_path)
    distinct = read(distinct_path)
    assert distinct['status'] == 'PASS'
    assert distinct['failures'] == distinct['skips'] == distinct['changedInputs'] == []
    distinct_contract = root / 'docs/testing/R16-AUDIO-DISTINCT-CAPACITY.json'
    bind(distinct_contract)
    assert [c['id'] for c in distinct['cases']] == read(distinct_contract)['cases']
    for field in ['hashes', 'artifactHashes']:
        for path, sha in distinct[field].items():
            bind(path, sha)
    isolated = []
    for case, field, maximum in zip(distinct['cases'], ['voices', 'buses'], [128, 32]):
        assert case['status'] == 'PASS'
        detail = case['details']
        assert detail['field'] == field and detail['admittedCount'] == maximum
        assert detail['rejectedCount'] == maximum + 1
        assert detail['duplicateIds'] == detail['duplicateComponentKeys'] == 0
        assert detail['rejectedBeforeRead'] and detail['restoredExactOutput']
        assert str(Path(detail['path'])) in distinct['artifactHashes']
        raw = read(detail['path'])
        admitted, over = raw['admitted'], raw['over']
        assert len(raw['ordinary']['voices']) == 128 and len(raw['ordinary']['buses']) == 32
        assert raw['admittedReads'] > 0 and raw['restoredReads'] > 0 and raw['rejectedBeforeRead']
        assert raw['uniqueOverflowIds'] == len(over['source'][field]) == maximum + 1
        assert len({r['id'] for r in over['source'][field]}) == maximum + 1
        assert len({json.dumps(k, sort_keys=True) for k, _ in over['components']}) == len(over['components'])
        removed = over['source'][field].pop()
        extra = [c for k, c in over['components'] if k == removed['key']]
        assert len(extra) == 1
        original_template = next(c for k, c in admitted['components'] if c['component_type'] == ('audio:voice' if field == 'voices' else 'audio:bus'))
        changed_id = 'voiceId' if field == 'voices' else 'busId'
        assert extra[0]['value'][changed_id] == removed['id']
        normalized = json.loads(json.dumps(extra[0]))
        normalized['value'][changed_id] = original_template['value'][changed_id]
        assert normalized == original_template, 'OVERFLOW_NOT_OTHERWISE_WELL_FORMED'
        over['components'] = [[k, c] for k, c in over['components'] if k != removed['key']]
        assert over == admitted, 'MORE_THAN_ONE_BINDING_CHANGED'
        isolated.append(detail)
    categories[2]['distinctSupplement'] = {'receipt': str(distinct_path), 'cases': isolated}
    categories[2]['limit'] = 'Distinct compiler129voice/33bus rejection now isolated; not physical128voice playback or independent runtime boundary proof.'
    cases.append({'id': config['checks'][2], 'status': 'PASS', 'categories': categories})

    failed = receipts['compiler']['failures'][0]
    assert failed['id'] == config['originalCaseIds']['compiler'][-1]
    assert '/audio2 remains unavailable/' in failed['error']
    assert 'Invalid identity, format, hash or duplicate ID.' in failed['error']
    admission = details('publicDelivery', 'independent-player-negative-source-resource-component-matrix')
    assert len(admission['cases']) == 6
    assert {c['code'] for c in admission['cases']} >= {'NATIVE_AUDIO2_RESOURCE_CLOSURE', 'NATIVE_AUDIO2_RESOURCE_METADATA', 'SDK_AUDIO_STATE_INVALID'}
    cases.append({'id': config['checks'][3], 'status': 'PASS', 'preservedFailure': failed,
                  'ordinaryPackageAdmission': admission, 'formalAccepted': 32, 'r16Accepted': 2,
                  'scope': 'Aggregate evidence only. Original compiler receipt remains FAIL; public admission does not replace device tests.'})
    report['status'] = 'PASS'
except Exception:
    report['error'] = traceback.format_exc()
report['hashes'] = bindings
report['artifactHashes'] = {str(p): digest(p) for p in out.iterdir() if p.is_file()}
(out / 'result.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf8')
print(json.dumps({'status': report['status'], 'cases': len(cases), 'bindings': len(bindings),
                  'path': str(out / 'result.json'), 'error': report.get('error')}))
raise SystemExit(report['status'] != 'PASS')
