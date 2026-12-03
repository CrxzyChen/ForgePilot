"""Audit delivery priorities against original tasks and recorded timing evidence.

This is metadata/readiness validation, not product or performance acceptance.
It never starts a workload, changes the roadmap, or rehashes binaries.
"""
import hashlib
import json
from pathlib import Path
import tempfile

ROOT = Path(__file__).resolve().parents[2]


def read(path):
    return json.loads((ROOT / path).read_text(encoding='utf-8'))


def reference(path):
    p = (ROOT / path).resolve()
    return {'path': str(p), 'sha256': hashlib.sha256(p.read_bytes()).hexdigest()}


def bound(ref):
    assert reference(ref['path'])['sha256'] == ref['sha256'], ref['path']
    return read(ref['path'])


def validate(plan, queue, assembly):
    tasks = {t['id']: t for r in plan['rounds'] for t in r['tasks']}
    cases = [c for t in tasks.values() for c in t['cases']]
    assert len(tasks) == plan['fixedTaskCount'] == 48
    assert len(cases) == len({c['id'] for c in cases}) == plan['fixedCaseCount'] == 192
    assert sum(t['status'] == 'PASSED' for t in tasks.values()) == plan['accepted']
    remaining = {t['id'] for t in tasks.values() if t['status'] != 'PASSED'}
    covered = {t for item in queue['queue'] for t in item['tasks']}
    assert covered == remaining, (sorted(remaining - covered), sorted(covered - remaining))
    assert queue['formalAdmission'] is False and queue['qualification'] == 'NOT_RUN'
    expected = [c['id'] for r in plan['rounds'] if r['code'] == 'R17' for t in r['tasks'] for c in t['cases']]
    assert [c['id'] for c in assembly['cases']] == expected
    assert all(c['formalStatus'] == next(x['status'] for x in cases if x['id'] == c['id'])
               for c in assembly['cases'])
    assert queue['queue'][0]['id'] == 'original-case-closure'
    return tasks


def validate_timing(timing):
    assert timing['status'] == 'SCOPED_CURRENT_ORDINARY_APPROVAL_18_CELLS_VERIFIED'
    coverage = timing['coverage']
    assert coverage['cells'] == 18 and coverage['measuredGroups'] == 1008
    assert coverage['requiredSkips'] == coverage['pilotGroups'] == 0
    expected = {(r, p, m) for r in (1, 2, 3) for p in ('2d', '3d', 'mixed') for m in ('common', 'full')}
    assert len(timing['cells']) == 18
    assert {(c['repetition'], c['preset'], c['captureMode']) for c in timing['cells']} == expected
    measured = [d for d in timing['distributions'] if d['phase'] == 'measured']
    assert len(measured) == 1008
    keys = [(d['repetition'], d['preset'], d['captureMode'], d['slot'], d['kind'], d['fileOrdinal']) for d in measured]
    assert len(set(keys)) == len(keys)
    assert all(m['n'] == 100 and m['p95'] <= 1000 for d in measured for m in d['metrics'].values())
    assert timing['aboveReferenceP95'] == []
    assert timing['formalAdmission'] is False and timing['qualification'] == 'NOT_RUN'
    return sum(d['metrics']['secondAnimationFrameMs']['aboveReference'] for d in measured)


def main():
    queue_path = 'docs/testing/ENGINE-DELIVERY-QUEUE-v1.json'
    queue = read(queue_path)
    plan = read(queue['authority'])
    assembly = read(queue['evidenceSources']['r17Cases'])
    status = read(queue['evidenceSources']['r17'])
    tasks = validate(plan, queue, assembly)
    registration_ref = status['currentOrdinaryApprovalFullTiming']['record']
    registration = bound(registration_ref)
    timing = bound(registration['verification'])
    slow_actions = validate_timing(timing)
    assert slow_actions == registration['slowActions']
    r16 = read(queue['evidenceSources']['r16'])
    functional = bound(r16['currentFunctionalProfileAdmission']['record'])
    rows = []
    for r in plan['rounds']:
        for task in r['tasks']:
            if task['status'] == 'PASSED':
                continue
            rows.append({'id': task['id'], 'round': r['code'], 'title': task['title'],
                         'formalStatus': task['status'], 'runner': task['runner'],
                         'priorities': [x['id'] for x in queue['queue'] if task['id'] in x['tasks']],
                         'formalDependencies': task['dependsOn'] + task['entryRoundDependencies'],
                         'qualification': 'NOT_RUN'})
    result = {
        'identity': 'engine-delivery-readiness/1', 'status': 'READINESS_METADATA_VERIFIED',
        'kind': 'NOT_EXECUTED_PRODUCT_ACCEPTANCE',
        'sources': [reference(p) for p in [queue_path, queue['authority'], queue['policy'],
                    *queue['evidenceSources'].values(), __file__]],
        'formalProgress': {'accepted': plan['accepted'], 'total': len(tasks), 'remaining': len(rows)},
        'remainingTasks': rows,
        'r16FunctionalProfile': {'reference': r16['currentFunctionalProfileAdmission']['record'],
                                'recordedStatus': functional['status'],
                                'remaining': r16['currentFunctionalProfileAdmission']['remaining']},
        'r17OriginalCases': [{'id': c['id'], 'formalStatus': c['formalStatus'],
                             'mappingStatus': c['mappingStatus'], 'remainingLabels': c['remaining'],
                             'emptyRemainingIsNotAcceptance': True} for c in assembly['cases']],
        'currentApprovalTiming': {'registration': registration_ref, 'verification': registration['verification'],
                                 'coverage': timing['coverage'], 'aboveReferenceP95': [],
                                 'individualSlowActionsRetained': slow_actions,
                                 'conclusion': 'Recorded selected timing target met; no new single-sample gate.'},
        'qualification': 'NOT_RUN', 'formalAdmission': False,
        'limits': ['Checks metadata and selected immutable receipt hashes, not current binary/source applicability or raw sample recollection.',
                   'Recorded R17 timing scope is not complete R17 qualification; original failures and formal dependencies remain.']}
    base = ROOT / 'artifacts/engine-functional/delivery-readiness'
    base.mkdir(parents=True, exist_ok=True)
    out = Path(tempfile.mkdtemp(prefix='audit-', dir=base)) / 'result.json'
    out.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps({'result': reference(out), 'status': result['status'],
                      'formalProgress': result['formalProgress'], 'slowActions': slow_actions}))


if __name__ == '__main__':
    main()
