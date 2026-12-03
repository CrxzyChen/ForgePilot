"""Verify private phase observations and report costs without qualifying performance."""
import hashlib
import json
import math
from pathlib import Path
import statistics
import sys


def read(path):
    return json.loads(Path(path).read_text(encoding='utf-8'))


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def describe(values):
    ordered = sorted(values)
    return {'samples': len(values), 'p50Ms': statistics.median(values),
            'p95Ms': ordered[math.ceil(.95 * len(ordered)) - 1],
            'maximumMs': max(values), 'totalMs': sum(values)}


prepared_path, observations_path, gate_path = map(Path, sys.argv[1:4])
prepared, observations, gate = map(read, (prepared_path, observations_path, gate_path))
for path, digest in prepared['bindings'].items():
    assert sha(path) == digest, path
raw_path = Path(prepared['phaseOutput'])
raw = read(raw_path)
assert raw['overflow'] == 0, 'PHASE_RETENTION_OVERFLOW'
assert 1 <= len(raw['records']) <= 4096
assert all(r['complete'] for r in raw['records']), 'INCOMPLETE_ADVANCE'
assert all(r['committed'] == r['first'] + r['count'] for r in raw['records'])
assert gate['status'] == 'PASS'
assert not gate['failures'] and not gate['skips'] and not gate['changedInputs']
assert gate['artifactHashes'][str(observations_path.resolve())] == sha(observations_path)
assert len(gate['cases']) == 1 and gate['cases'][0]['status'] == 'PASS'
for path, digest in gate['artifactHashes'].items():
    assert sha(path) == digest, path
assert len(observations['rows']) == 1
execution = observations['rows'][0]
assert execution['status'] == 'PASS' and execution['sourcePreserved']
assert len(execution['events']) == 5
assert all(e['status'] == 'PASS' for e in execution['events'])
assert execution['applicationExit'] == {'code': 0, 'signal': None}
assert execution['elapsedMs'] >= 30000
rows = [r for r in raw['records'] if r['status'] == 'running' and r['count'] == 1]
assert len(rows) >= 100, 'INSUFFICIENT_PHASE_RECORDS'
columns = {name: [] for name in ('nativeWait', 'postNative', 'uiPublication', 'summaryPublication', 'advanceTotal')}
for row in rows:
    times = [row[k] for k in ('started', 'native', 'uiStart', 'uiEnd', 'end')]
    assert all(math.isfinite(t) for t in times) and times == sorted(times)
    for key, value in zip(columns, [times[1]-times[0], times[2]-times[1],
                                   times[3]-times[2], times[4]-times[3], times[4]-times[0]]):
        columns[key].append(value)
gaps = [b['started'] - a['end'] for a, b in zip(raw['records'], raw['records'][1:])
        if a['status'] == b['status'] == 'running' and a['generation'] == b['generation']
        and a['count'] == b['count'] == 1 and b['first'] == a['committed']]
assert gaps and min(gaps) >= 0
result = {
    'identity': 'r18-studio-phase-review/1', 'status': 'VERIFIED_DIAGNOSTIC_ONLY',
    'qualification': 'NOT_RUN', 'formalAdmission': False,
    'bindings': {str(p.resolve()): sha(p) for p in
                 [Path(__file__), prepared_path, observations_path, gate_path, raw_path]},
    'totalRecords': len(raw['records']), 'runningSingleTickRecords': len(rows),
    'phases': {k: describe(v) for k, v in columns.items()}, 'interAdvanceGap': describe(gaps),
    'phaseSharesOfSummedAdvanceTime': {k: sum(v)/sum(columns['advanceTotal'])
                                    for k, v in columns.items() if k != 'advanceTotal'},
    'functionalRecoveryEvents': 5, 'normalExit': True,
    'limits': ['Diagnostic observer overhead is uncalibrated.',
               'Native wait includes transport and scheduling.',
               'No frame-time, GPU, physical-input, memory or Release qualification.',
               'Shares use summed measured durations; independent percentiles are never added.'],
}
if (prepared_path.parent / 'worker-edits.json').exists():
    worker_rows = raw.get('workerRecords', [])
    assert worker_rows and raw['workerOverflow'] == 0, 'MISSING_OR_OVERFLOWED_WORKER_PHASES'
    assert len(worker_rows) <= 4096
    assert all(r['committed'] == r['first'] + r['count'] for r in worker_rows)
    single = [r for r in worker_rows if r['count'] == 1]
    assert len(single) >= 100
    stages = [('nativeRequest', 'start', 'reply'), ('receiptValidation', 'reply', 'validation'),
              ('projection', 'validation', 'projection'), ('poseRefresh', 'projection', 'end')]
    for r in worker_rows:
        times = [r[k] for k in ['start', 'reply', 'validation', 'projection', 'end']]
        assert all(math.isfinite(t) for t in times) and times == sorted(times)
    result['workerSingleTickPhases'] = {
        name: describe([r[end]-r[start] for r in single]) for name, start, end in stages}
    result['workerScope'] = 'All single-Tick worker advances, including startup and paused commands; not identical to running-only outer scope.'
    result['workerRecords'] = len(worker_rows)
    result['bindings'][str((prepared_path.parent / 'worker-edits.json').resolve())] = sha(prepared_path.parent / 'worker-edits.json')
if (prepared_path.parent / 'ui-edits.json').exists():
    requests, publications = raw.get('uiRequests', []), raw.get('uiPublications', [])
    assert raw.get('uiOverflow') == 0, 'UI_PHASE_RETENTION_OVERFLOW'
    assert 100 <= len(requests) <= 4096 and 100 <= len(publications) <= 4096
    patches = [r for r in requests if r['op'] == 'patch_document']
    assert len(patches) >= 100 and all(r['complete'] for r in patches)
    by_key = {(r['token'], r['sequence']): r for r in publications}
    assert len(by_key) == len(publications), 'DUPLICATE_UI_PUBLICATION'
    columns = {k: [] for k in ('queueAndCopy', 'preflight', 'nativeRequest',
                             'replyBeforePublication', 'publicationValidation',
                             'consumerDelivery', 'commitAfterDelivery', 'requestTotal')}
    for r in patches:
        p = by_key[(r['token'], r['sequence'])]
        assert p['op'] == 'patch_document' and not p['reset']
        times = [r['start'], r['admitted'], r['preflight'], r['reply'], p['start'],
                 p['delivery'], p['acknowledged'], r['end']]
        assert all(math.isfinite(t) for t in times) and times == sorted(times)
        assert p['acknowledged'] <= p['end'] <= r['end']
        for name, duration in zip(columns, [b-a for a, b in zip(times, times[1:])] + [times[-1]-times[0]]):
            columns[name].append(duration)
    result['uiDocumentPatchPhases'] = {k: describe(v) for k, v in columns.items()}
    result['uiScope'] = 'All completed patch_document commands, including startup and paused commands. Consumer delivery includes IPC, synchronous renderer application and acknowledgement; it is not compositor, scanout or GPU time.'
    result['uiCounts'] = {'requests': len(requests), 'publications': len(publications), 'patches': len(patches),
                          'updatesPerPatch': sorted(set(by_key[(r['token'], r['sequence'])]['updates'] for r in patches))}
    result['bindings'][str((prepared_path.parent / 'ui-edits.json').resolve())] = sha(prepared_path.parent / 'ui-edits.json')
path = prepared_path.parent / 'review.json'
assert not path.exists(), 'REVIEW_ALREADY_EXISTS'
path.write_text(json.dumps(result, indent=2) + '\n', encoding='utf-8')
print(json.dumps({'path': str(path), 'sha256': sha(path), 'records': len(rows),
                  'phases': result['phases'], 'interAdvanceGap': result['interAdvanceGap'],
                  'shares': result['phaseSharesOfSummedAdvanceTime'],
                  'workerSingleTickPhases': result.get('workerSingleTickPhases'),
                  'uiDocumentPatchPhases': result.get('uiDocumentPatchPhases')}))
