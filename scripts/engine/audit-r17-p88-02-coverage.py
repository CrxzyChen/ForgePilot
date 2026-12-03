"""Requirement/evidence reconciliation, never a replacement acceptance runner."""
import copy
import hashlib
import json
import tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
PROFILE = 'docs/testing/R17-P88-02-COVERAGE-AUDIT-v1.json'
read = lambda p: json.loads((ROOT / p).read_text(encoding='utf-8-sig'))
bindings = {}


def digest(p):
    with p.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def bind(p, expected=None):
    p = (ROOT / p).resolve()
    value = digest(p)
    assert expected is None or value == expected, str(p)
    bindings[str(p)] = value
    return value


def write(p, value):
    p.write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


profile = read(PROFILE)
status = read('docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json')
assembly = read('docs/testing/R17-ORIGINAL-CASE-ASSEMBLY-v2.json')
base = ROOT / 'artifacts/engine-functional/r17-p88-02-coverage-audit'
base.mkdir(exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='record-', dir=base))
for filename in ['R17-INDEPENDENT-CONSTRUCTION-STATUS.json', 'R17-ORIGINAL-CASE-ASSEMBLY-v2.json']:
    snapshot = out / (filename + '.before')
    snapshot.write_bytes((ROOT / 'docs/testing' / filename).read_bytes())
    bind(snapshot)
bind(PROFILE)
for p in profile['authority']:
    bind(p)
bind('docs/testing/R17-ORIGINAL-CASE-ASSEMBLY-v2.json', status['currentOriginalCaseAssembly']['sha256'])
for p in ['lib/roadmap.ts', 'docs/design/ENGINE-ACCEPTANCE-POLICY-v2.json']:
    bind(p)


def walk(value):
    if isinstance(value, dict):
        yield value
        for child in value.values():
            yield from walk(child)
    elif isinstance(value, list):
        for child in value:
            yield from walk(child)


original = {v['id']: v for v in walk(read(profile['authority'][1])) if v.get('id') in profile['originalCases']}
assert len(original) == 4
for case in assembly['cases']:
    if case['id'] in original:
        for field in ['scenario', 'expected']:
            assert case[field] == original[case['id']][field]
        assert case['formalStatus'] == 'NOT_RUN' and case['formalAdmission'] is False

keys = ['nativeReplay', 'nativeInputLog', 'completedJourneys', 'hostIntegration',
        'addressedDiagnosticRefresh', 'buildResourceDiagnostics', 'compileDiagnostics',
        'workerCompileDiagnostics', 'compileStateDiagnostics', 'controlContinuation',
        'observationCostV2']
records = {}
references = {}
for key in keys:
    support = status['support'][key]
    bind(support['receipt'], support['receiptSha256'])
    records[key] = read(support['receipt'])
    references[key] = {k: support[k] for k in ['receipt', 'receiptSha256']}

gates = {}
currency = {}


def gate(key, path):
    data = read(path)
    bind(path)
    assert data['status'] == 'PASS'
    assert data['failures'] == data['skips'] == data['changedInputs'] == []
    assert all(c['status'] == 'PASS' for c in data['cases'])
    with ThreadPoolExecutor(max_workers=4) as pool:
        list(pool.map(lambda item: bind(*item), data['artifactHashes'].items()))
    production = []
    for p, expected in data['hashes'].items():
        absolute = (ROOT / p).resolve()
        try:
            relative = absolute.relative_to(ROOT).as_posix()
        except ValueError:
            continue
        if relative.startswith(('studio/', 'crates/', 'sdk/', 'schemas/')):
            production.append((absolute, relative, expected))
    with ThreadPoolExecutor(max_workers=4) as pool:
        hashes = list(pool.map(lambda item: digest(item[0]), production))
    mismatches = []
    for (absolute, relative, expected), actual in zip(production, hashes):
        bindings[str(absolute)] = actual
        if expected != actual:
            mismatches.append(dict(path=relative, recorded=expected, current=actual))
    currency[key] = dict(checkedProductionFiles=len(production), mismatches=mismatches,
                         wholeRecordedClosureReadmitted=False)
    gates[key] = dict(path=path, data=data)
    return data


def raw(g, ending='observations.json'):
    matches = [p for p in g['artifactHashes'] if p.endswith(ending)]
    assert len(matches) == 1, (ending, matches)
    return read(matches[0])


replay = gate('nativeReplay', references['nativeReplay']['receipt'])
replay_rows = raw(replay)
negative = [r for r in replay_rows if 'failed' in r]
assert {r['preset'] for r in negative} == {'2d', '3d', 'mixed'}
for row in negative:
    failure = row['failed']
    assert failure['status'] == 'failed' and failure['passed'] is False and failure['tick'] == 5
    assert failure['diagnostics'][0]['systemId'] == 'system:neutral'
    assert failure['diagnostics'][0]['file'] == 'scripts/neutral.ts'
    assert len([d for d in row['mismatch']['diagnostics'] if d['code'] == 'NATIVE_REPLAY_HASH_MISMATCH']) == 24
uncompared = [r for r in replay_rows if 'first' in r]
assert len(uncompared) == 3
assert all(r['first']['passed'] is False and r['first']['comparison'] == 'NOT_RUN' for r in uncompared)

log = gate('nativeInputLog', references['nativeInputLog']['receipt'])
assert len(log['cases']) == 5
assert log['cases'][3]['details']['defaultCompleteRecipeRetention'] == 0
assert log['cases'][4]['details']['actualLiveOverflow'] is True
assert log['cases'][4]['details']['failedExportRejected'] is True

journey = gate('completedJourneys', references['completedJourneys']['receipt'])
journey_rows = raw(journey)
assert {r['preset'] for r in journey_rows} == {'2d', '3d', 'mixed'}
for row in journey_rows:
    assert row['sourceChanges'] == 24 and row['sourceUnavailableDuringLaunch'] is True
    assert row['player']['status'] == 'completed' and row['player']['tick'] == 24
    player = {json.dumps(k, sort_keys=True): v for k, v in row['player']['components']}
    native = {json.dumps(json.loads(k), sort_keys=True): v for k, v in row['nativeComponents']}
    assert player == native
    assert row['windowAndDeviceQualification'] == 'NOT_RUN'
    process = raw(journey, row['preset'] + '-process.json')
    assert process['exit'] == 0 and process['sourceUnavailable'] is True
    bind(process['executable'], process['executableSha256'])

host = records['hostIntegration']
assert host['workload'] == dict(presets=3, priorAuthoringChangesPerPreset=24,
    hostPathsPerPreset=4, committedTicksPerHost=24, totalCommittedTicks=288,
    selectedComponents=[13, 17, 19], inputEventsPerHost=23)
for key in ['hosts', 'selection', 'live', 'wire']:
    gate('host/' + key, host['receipts'][key])

for key in ['buildResourceDiagnostics', 'compileDiagnostics', 'workerCompileDiagnostics', 'compileStateDiagnostics']:
    r = records[key]
    current = gate(key, r['current'])
    assert len(current['cases']) == 9
    assert len(r['baselineFailures']) == 9 if isinstance(r['baselineFailures'], list) else r['baselineFailures'] == 9
    bind(r['baseline'])
    baseline = read(r['baseline'])
    assert baseline['status'] == 'FAIL' and len(baseline['failures']) == 9

refresh = records['addressedDiagnosticRefresh']
for name, path in refresh['currentGates'].items():
    if name != 'replay':
        gate('diagnostic/' + name, path)
assert refresh['parserSelections'] == 12 and refresh['comparedParserRows'] == 16
assert any('original 2d fixture' in text for text in refresh['limitations'])

continuation = records['controlContinuation']
assert continuation['historicalAssertionStatus'] == 'FAIL'
assert continuation['nativeTestScenarioRecords'] == 17
test = read(continuation['nativeTestExecution'])
bind(continuation['nativeTestExecution'])
assert test['status'] == 'PASS' and test['record']['liveWorldPreserved'] is True
script_failure = next(c for c in test['record']['cases'] if c['name'] == 'native-script-failure')['result']
assert script_failure['status'] == 'failed'
assert any(a['status'] == 'unavailable' for a in script_failure['assertions'])

observer = gate('observationCostV2', records['observationCostV2']['gate'])
timing_records = 0
default_ticks = 0
for path in observer['artifactHashes']:
    if path.endswith('-counters.json'):
        row = read(path)
        assert row['status'] == 'PASS'
        for sample in row['samples']:
            timing = sample['receipt']['timing']
            assert timing['format'] == 'native-tick-timing/1'
            for entry in timing['records']:
                assert set(entry) == {'tick', 'elapsed_ms', 'committed'}
                timing_records += 1
    elif path.endswith('-default.json'):
        row = read(path)
        assert all('timing' not in sample['receipt'] for sample in row['samples'])
        default_ticks += len(row['samples'])
assert timing_records == default_ticks == 972
for p in ['studio/contracts/session-data.ts', 'studio/runtime-host/native-world-work.ts',
          'studio/runtime-host/native-tick-timing.ts', 'crates/engine-runtime/src/native_session.rs',
          'crates/engine-runtime/src/native_session/timing.rs']:
    bind(p)

requirements = [
    dict(id='addressed-script-errors', cases=['P88-02-C1', 'P88-02-C2'], state='SCOPED_EVIDENCE_VERIFIED', evidence=['nativeReplay', 'controlContinuation'], limitation='Script system/file/Tick addresses; no per-system cost attribution.'),
    dict(id='addressed-resource-build-errors', cases=['P88-02-C1', 'P88-02-C2'], state='SCOPED_EVIDENCE_VERIFIED', evidence=['buildResourceDiagnostics'], limitation='Selected config and source/derived hash failures; not all possible resource/build errors.'),
    dict(id='compiler-state-and-publication', cases=['P88-02-C1', 'P88-02-C2'], state='SCOPED_EVIDENCE_VERIFIED', evidence=['compileDiagnostics', 'workerCompileDiagnostics', 'compileStateDiagnostics'], limitation='Actual transpile syntax diagnostics; not arbitrary semantic typechecking or GUI click-through.'),
    dict(id='replay-and-missing-evidence', cases=['P88-02-C1', 'P88-02-C2', 'P88-02-C3'], state='SCOPED_EVIDENCE_VERIFIED', evidence=['nativeReplay', 'nativeInputLog', 'controlContinuation'], limitation='No expected hash stays NOT_RUN; failed tests can have unavailable assertions. This is not all mandatory round evidence.'),
    dict(id='three-completed-journeys-and-offline-player', cases=['P88-02-C1', 'P88-02-C3'], state='SCOPED_EVIDENCE_VERIFIED', evidence=['completedJourneys', 'hostIntegration'], limitation='Three 24-change journeys and component parity, not full GUI/device journey or solver-state equivalence.'),
    dict(id='system-resource-cost-attribution', cases=['P88-02-C1'], state='NOT_ESTABLISHED', evidence=['observationCostV2'], limitation='972 observed timing rows contain only tick/elapsed_ms/committed. Aggregate counters and error addresses cannot identify system/resource costs. Source inspection is not a new runtime failure baseline.'),
    dict(id='diagnostic-budget-entry-coverage', cases=['P88-02-C2'], state='PARTIAL_COVERAGE', evidence=['addressedDiagnosticRefresh', 'nativeInputLog', 'compileStateDiagnostics'], limitation='Original diagnostic return/parser/source-MCP budget checks use 2d. Three-preset ordinary-entry budget coverage needs explicit completion or justified scoped reuse; no missing implementation is inferred solely from missing tests.'),
    dict(id='cold-build-replay-timing', cases=['P88-02-C4'], state='PARTIAL_COVERAGE', evidence=[], limitation='Cold build and hot replay remain separate; earlier bounded build baselines do not establish full performance qualification.'),
    dict(id='observer-qualification', cases=['P88-02-C4'], state='PARTIAL_COVERAGE', evidence=['observationCostV2'], limitation='972 default native Ticks omit timing. Existing observer comparisons have limited entry/load scopes; GUI/build and memory qualification remain open.')
]
result = dict(identity='r17-p88-02-coverage-audit-record/1', status='REVIEWED_WITH_EXPLICIT_GAPS',
    profile=PROFILE, originalCases=profile['originalCases'], references=references,
    requirements=requirements, sourceCurrency=currency,
    timingEvidence=dict(rows=timing_records, fields=['tick', 'elapsed_ms', 'committed'], perSystemResourceCostEstablished=False),
    preservedHistoricalControlStatus='FAIL', productModified=False,
    qualification='NOT_RUN', formalAdmission=False, formalProgress=status['formalProgress'],
    auditBoundary='Receipt identities, selected actual raw artifacts and current production-source hashes. Prior audited receipts retain their stated boundary; this audit is not a recursive revalidation of every transitive source/binary or a new case execution.')


def validate(value):
    assert value['formalAdmission'] is False and value['qualification'] == 'NOT_RUN'
    assert value['timingEvidence']['perSystemResourceCostEstablished'] is False
    assert value['preservedHistoricalControlStatus'] == 'FAIL'
    open_ids = {r['id'] for r in value['requirements'] if r['state'] in ['NOT_ESTABLISHED', 'PARTIAL_COVERAGE']}
    assert open_ids == set(profile['expectedOpenItems'])


validate(result)
controls = []
for name, mutate in [
    ('promote-to-formal-pass', lambda x: x.update(formalAdmission=True)),
    ('aggregate-is-attribution', lambda x: x['timingEvidence'].update(perSystemResourceCostEstablished=True)),
    ('erase-missing-attribution', lambda x: x['requirements'][5].update(state='SCOPED_EVIDENCE_VERIFIED')),
    ('erase-historical-failure', lambda x: x.update(preservedHistoricalControlStatus='PASS')),
]:
    corrupted = copy.deepcopy(result)
    mutate(corrupted)
    try:
        validate(corrupted)
    except AssertionError:
        controls.append(name)
    else:
        raise AssertionError(name)
bind(__file__)
result.update(bindings=bindings, corruptionControls=controls)
write(out / 'record.json', result)
print(json.dumps(dict(path=str(out / 'record.json'), sha256=digest(out / 'record.json'),
    bindings=len(bindings), controls=len(controls), status=result['status'], openItems=profile['expectedOpenItems'])))
