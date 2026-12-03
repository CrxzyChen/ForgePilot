"""Register completed reference integrity and exact remaining trend-method gaps."""
import hashlib
import json
from pathlib import Path
import tempfile

ROOT = Path(__file__).resolve().parents[2]
def read(path): return json.loads(Path(path).read_text(encoding='utf-8-sig'))
def sha(path):
    with Path(path).open('rb') as stream: return hashlib.file_digest(stream, 'sha256').hexdigest()
def write(path, value):
    path = Path(path); temporary = path.with_suffix('.tmp')
    temporary.write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    temporary.replace(path)
def ref(path): return {'path': str(path), 'sha256': sha(path)}

matrix = ROOT / 'artifacts/engine-functional/r16-bounded-calibration-observer/prepared-v4-rcgbq4k6'
audit_path = matrix / 'review-c0x7efz4/result.json'
audit, collected = read(audit_path), read(matrix / 'result.json')
assert audit['status'] == 'PASS_REFERENCE_INTEGRITY_ONLY' and not audit['failure'] and len(audit['windows']) == 6
assert collected['status'] == 'COLLECTED_PENDING_INDEPENDENT_REVIEW' and not collected['failure']
assert not collected['notRunArms'] and not collected['changedInputs']
for p, h in audit['hashes'].items(): assert sha(p) == h, p
previous_registration = ROOT / 'artifacts/engine-functional/r16-timeline-writer/registered-v_gwh1m7/registration.json'
protected = read(previous_registration)['protected']
assert len(protected) == 5
for p, h in protected.items(): assert sha(ROOT / p) == h, p
out = Path(tempfile.mkdtemp(prefix='reviewed-', dir=ROOT / 'artifacts/engine-functional/r16-timeline-writer'))
windows, transient, roles = [], [], []
complete_series = missing_series = total_ticks = 0
for window in audit['windows']:
    directory = matrix / f"pair-{window['repetition']}-{window['arm']}"
    timeline = read(directory / 'timeline/final.json')
    cycles = read(directory / 'cycles.json')
    assert len(cycles) == 39 and sum(c['completedFrames'] for c in cycles) == 4680
    if window['arm'] == 'active':
        resource = read(directory / 'resource-audit.json')
        assert resource['observedResourceAndWorkChecks'] == 'PASS' and not resource['failures']
        total_ticks += sum(c['committedTicks'] for c in cycles)
    assert timeline['writer']['sealed'] and timeline['writer']['failure'] is None
    assert timeline['writer']['pendingRecords'] == timeline['writer']['pendingBytes'] == 0
    aggregate = []
    missing = {}
    endpoint_roles = {p['pid']: p['type'] + (':' + p['serviceName'] if 'serviceName' in p else '')
                      for p in cycles[-1]['afterClose']}
    for group in window['groups']:
        aggregate.append({'dpi': group['dpi'], 'metric': group['metric'],
            **{k: group['aggregate'][k] for k in ['slopeMiBPerReopen', 'medianGrowthMiB', 'positiveSlopeAndMedianGrowth']}})
        for owner in group['processes']:
            if not owner['completeTenPoints']:
                missing_series += 1
                missing[(owner['pid'], owner['birth'])] = owner
            else:
                complete_series += 1
                roles.append({'repetition': window['repetition'], 'arm': window['arm'], 'dpi': group['dpi'],
                    'metric': group['metric'], 'pid': owner['pid'], 'birth': owner['birth'],
                    'endpointElectronRole': endpoint_roles.get(owner['pid']),
                    'slopeMiBPerReopen': owner['slopeMiBPerReopen'], 'medianGrowthMiB': owner['medianGrowthMiB']})
    if missing:
        events = [json.loads(line) for line in (directory / 'timeline/samples.jsonl').read_text(encoding='utf-8').splitlines()]
        for key, series in missing.items():
            observed = []
            for i, event in enumerate(events):
                for process in event['sample']['observation']['processes']:
                    if (process['pid'], process['birthFileTime100ns']) == key:
                        observed.append((i, process))
            assert observed
            first, last = observed[0][0], observed[-1][0]
            assert 0 < first <= last < len(events) - 1
            before, after = events[first-1], events[last+1]
            assert before['slot'] + 1 == events[first]['slot'] and events[last]['slot'] + 1 == after['slot']
            assert all(not any((p['pid'], p['birthFileTime100ns']) == key for p in e['sample']['observation']['processes'])
                       for e in events[last+1:])
            boundaries = [c['cycle'] for c in cycles if any((p['pid'], p['birthFileTime100ns']) == key
                          for p in c['afterCloseTree']['processes'])]
            transient.append({'repetition': window['repetition'], 'arm': window['arm'],
                'pid': key[0], 'birth': key[1], 'name': observed[0][1]['name'], 'parent': observed[0][1]['parent'],
                'boundaryCycles': boundaries, 'observedSlots': [events[i]['slot'] for i, _ in observed],
                'previousAbsentSlot': before['slot'], 'followingAbsentSlot': after['slot'],
                'absentThroughFinalSlot': events[-1]['slot'], 'missingDpiCycles': series['missingCycles'],
                'trend': None, 'interpretation': 'Observed finite native-owner lifetime, not a ten-point persistent trend. No zero filling or identity splicing; all bytes remain in aggregate samples and peaks.',
                'raw': ref(directory / 'timeline/samples.jsonl'), 'cycles': ref(directory / 'cycles.json')})
    windows.append({'repetition': window['repetition'], 'arm': window['arm'], 'parent': window['parent'],
        'timeline': window['timeline'], 'writer': timeline['writer'], 'aggregateTrends': aggregate,
        'result': ref(directory / 'result.json')})
assert len(transient) == 3 and all(t['boundaryCycles'] == [14] for t in transient)
assert complete_series == 180 and missing_series == 6
assert sum(w['timeline']['samples'] for w in windows) == 34600
active = [w for w in windows if w['arm'] == 'active']
summary = {'parents': 6, 'cycles': 234, 'rawBoundaryQueries': 474, 'frameRecords': 28080,
    'activeCompletedFrames': 14040, 'activeCommittedTicks': total_ticks,
    'timelineSamples': 34600, 'missingTimelineSlots': 0,
    'completePersistentMetricSeries': complete_series, 'incompleteTransientMetricSeries': missing_series,
    'transientOwners': 3, 'activeSampledRssPeakMiB': [w['timeline']['sampledTreeRssPeakMiB'] for w in active],
    'studioTreeBudgetMiB': 1536,
    'maximumWriterPendingRecords': max(w['writer']['peakPendingRecords'] for w in windows),
    'maximumWriterPendingBytes': max(w['writer']['peakPendingBytes'] for w in windows),
    'maximumFlushMs': max(w['writer']['maximumFlushMs'] for w in windows)}
next_action = ('The fixed V4 matrix is terminal and independently reviewed: session95577 exited0; prepared-v4-rcgbq4k6/review-c0x7efz4/result.json is PASS_REFERENCE_INTEGRITY_ONLY. '
    'Do not poll/restart either session95577 or failedV3session81998, and do not repeat the unchanged six-parent matrix. '
    'Next resolve the demonstrated bounded-trend admission gap: three finite git/conhost helper owners appear only in pair3active cycle14; complete native timelines show their birth/absence boundaries and no later reappearance. '
    'The current v1 evaluator rejects every incomplete cohort, including these short-lived helpers. Freeze a versioned lifecycle-aware admission before implementation; '
    'retain all raw aggregate/peak bytes, exact PID+birth identity, and missing persistent/replaced-owner rejection. Never zero-fill or splice transient owners into a persistent trend. '
    'Numerical trend basis remains independently required: activity has positive aggregate/per-process slopes and endpoint growth in multiple groups. '
    'Review bounded owner/platform rationale before freezing any numeric tolerance and before separate qualification parents; do not fit observed positive drift or idle noise into a passing allowance. '
    'Use existing records for this review; no new heap snapshots, unchanged long runs or closed micro-optimizations without a specific missing original assertion. '
    'Fullframe/input/GPU/observer numerical qualification and deferred devices remain separate. Formal33/48,R17scoped23/24,R18scoped17/24 unchanged.')
record = {'identity': 'r16-current-bounded-calibration-v4-reviewed/1',
    'status': 'PASS_REFERENCE_INTEGRITY_TREND_QUALIFICATION_UNRESOLVED',
    'summary': summary, 'windows': windows, 'transientOwnerReview': transient,
    'persistentRoleTrends': roles,
    'roleLabelScope': 'Endpoint Electron type labels are diagnostic only; native PID+birth identities and raw metrics remain authoritative.',
    'originalCases': ['P86-02-C2', 'P90-02-C4', 'P91-02-C3'],
    'references': {'matrix': ref(matrix / 'result.json'), 'audit': ref(audit_path), 'previousRegistration': ref(previous_registration),
        'failedV3Matrix': ref(matrix.parent / 'prepared-Fi5u2e/result.json')},
    'source': {str(Path(__file__).resolve()): sha(__file__),
        str(ROOT / 'scripts/engine/r16_bounded_trend_admission.py'): sha(ROOT / 'scripts/engine/r16_bounded_trend_admission.py')},
    'nextAction': next_action, 'numericTolerance': None, 'qualification': 'NOT_RUN', 'formalAdmission': False}
write(out / 'record.json', record)
pointer = {**ref(out / 'record.json'), 'status': record['status'], 'summary': summary,
    'qualification': 'NOT_RUN', 'formalAdmission': False}
changed = []
def update(value):
    if isinstance(value, dict): return {k: update(v) for k, v in value.items()}
    if isinstance(value, list): return [update(v) for v in value]
    if isinstance(value, str) and value.startswith('Continue the new fixed V4 bounded-calibration matrix:'): return next_action
    return value
for name in ['ENGINE-DELIVERY-QUEUE-v1.json', 'R17-INDEPENDENT-CONSTRUCTION-STATUS.json', 'R18-INDEPENDENT-CONSTRUCTION-STATUS.json']:
    path = ROOT / 'docs/testing' / name; before = path.read_bytes()
    (out / (name + '.before')).write_bytes(before)
    document = update(read(path)); document['currentBoundedCalibrationV4Review'] = pointer
    document['currentBoundedCalibrationV4']['executionOutcome'] = {'status': collected['status'], 'toolSession': '95577_EXITED_0',
        'result': ref(matrix / 'result.json'), 'independentReview': ref(audit_path), 'qualified': False}
    write(path, document)
    changed.append({'path': str(path), 'before': hashlib.sha256(before).hexdigest(), 'after': sha(path)})
for p, h in protected.items(): assert sha(ROOT / p) == h, p
plan = read(ROOT / 'docs/design/ENGINE-FUNCTIONAL-PLAN.json')
assert sum(r['accepted'] for r in plan['rounds']) == 33 and plan['fixedTaskCount'] == 48
write(out / 'registration.json', {'status': 'REGISTERED_REFERENCE_REVIEW_NOT_QUALIFICATION', 'record': pointer,
    'documents': changed, 'protected': protected, 'formalProgress': '33/48', 'R17Scoped': '23/24', 'R18Scoped': '17/24',
    'qualification': 'NOT_RUN', 'formalAdmission': False})
print(json.dumps({'record': str(out / 'record.json'), 'registration': str(out / 'registration.json'), 'summary': summary}))
