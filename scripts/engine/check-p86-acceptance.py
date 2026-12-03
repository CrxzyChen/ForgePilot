"""Run the original R16 closing cases without promoting partial evidence.

This entry reads immutable selected receipts and recomputes their bindings and
available numeric observations. It never runs a device, mutates the roadmap,
waives a prerequisite, or converts a historical failure into current success.
"""
import argparse
import hashlib
import json
import math
from pathlib import Path
import tempfile

ROOT = Path(__file__).resolve().parents[2]
CONFIG = 'docs/testing/R16-CLOSING-ACCEPTANCE-MAP.json'


def read(path):
    return json.loads((ROOT / path).read_text(encoding='utf8'))


def digest(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def numeric(value, limit, allow_negative=False):
    return (isinstance(value, (int, float)) and not isinstance(value, bool)
            and math.isfinite(value) and (allow_negative or value >= 0) and value <= limit)


def receipt_issues(report, expected_ids):
    issues = []
    ids = [case.get('id') for case in report.get('cases', [])]
    if ids != expected_ids or len(set(ids)) != len(ids):
        issues.append('ORIGINAL_CASE_IDENTITY_MISMATCH')
    if report.get('status') != 'PASS':
        issues.append('RECEIPT_NOT_PASS')
    if any(case.get('status') != 'PASS' for case in report.get('cases', [])):
        issues.append('REQUIRED_CASE_NOT_PASS')
    for field in ('failures', 'skips', 'changedInputs'):
        if report.get(field):
            issues.append(field.upper())
    return issues


def prerequisites(round16):
    rows = []
    for task in round16['tasks'][:5]:
        expected = [f"{task['id']}-C{i}" for i in range(1, 5)]
        issues = receipt_issues(dict(status='PASS' if task['status'] == 'PASSED' else task['status'],
                                     cases=task['cases']), expected)
        if not task['evidence']:
            issues.append('NO_FORMAL_EVIDENCE')
        rows.append(dict(task=task['id'], status=task['status'], caseIds=expected,
                         cases=[dict(id=c['id'], status=c['status']) for c in task['cases']],
                         evidence=task['evidence'], issues=issues))
    return rows


class Inspector:
    def __init__(self, policy):
        self.policy = policy
        self.hashes = {}
        self.cache = {}
        self.rows = {}
        self.reports = {}

    def sha(self, path):
        path = (ROOT / path).resolve()
        if path not in self.cache:
            self.cache[path] = digest(path) if path.is_file() else None
        return self.cache[path]

    def bind(self, path):
        path = (ROOT / path).resolve()
        value = self.sha(path)
        if value is None:
            raise AssertionError('Missing selected input: ' + str(path))
        self.hashes[str(path)] = value
        return value

    def inspect(self, key):
        selection = self.policy['receipts'][key]
        path = (ROOT / selection['path']).resolve()
        assert self.bind(path) == selection['sha256'], key + ': changed selected receipt'
        report = read(path)
        changes, artifacts, snapshots = [], [], []
        for field in ('hashes', 'artifactHashes'):
            entries = report.get(field, {})
            assert isinstance(entries, dict), key + ': invalid binding map'
            for item, expected in entries.items():
                assert isinstance(expected, str) and len(expected) == 64
                actual = self.sha(item)
                if actual is not None:
                    self.hashes[str((ROOT / item).resolve())] = actual
                if actual != expected:
                    row = dict(path=item, recorded=expected, current=actual, map=field)
                    if field == 'artifactHashes':
                        artifacts.append(row)
                    else:
                        changes.append(row)
                if field == 'hashes' and report.get('scope') == 'BASELINE':
                    snapshot = report.get('sourceSnapshots', {}).get(item)
                    restored = (path.parent / snapshot).resolve() if snapshot else None
                    valid = restored is not None and self.sha(restored) == expected
                    if valid:
                        self.bind(restored)
                    snapshots.append(dict(path=item, snapshot=str(restored) if restored else None,
                                          status='MATCH' if valid else 'MISSING_OR_CHANGED'))
        ids = [case.get('id') for case in report.get('cases', [])]
        assert ids == selection['caseIds'], key + ': original identities changed'
        assert report.get('status') == selection['status'], key + ': original status changed'
        row = dict(key=key, path=str(path), recordedStatus=report.get('status'),
                   cases=[dict(id=c.get('id'), status=c.get('status')) for c in report.get('cases', [])],
                   failures=report.get('failures', []), skips=report.get('skips', []),
                   recordedChangedInputs=report.get('changedInputs', []),
                   currentlyChangedSources=changes, changedArtifacts=artifacts, baselineSnapshots=snapshots,
                   bindingCount=sum(len(report.get(f, {})) for f in ('hashes', 'artifactHashes')),
                   sourceCurrency='MATCH' if not changes else 'HISTORICAL_OR_CHANGED',
                   interpretation=selection['scope'])
        self.rows[key] = row
        self.reports[key] = report
        return row


def measurements(inspector, contract, amendment):
    budgets = contract['budgets']
    observations = []

    def add(key, metric, value, label):
        limit = budgets[metric]
        observations.append(dict(receipt=key, metric=metric, label=label, value=value, budget=limit,
                                 recordedBudgetStatus='PASS' if numeric(value, limit, metric == 'warmRssGrowthMiB') else 'FAIL',
                                 currentSourceBinding=inspector.rows[key]['sourceCurrency'],
                                 qualification='NOT_ADMITTED_BY_NUMERIC_VALUE_ALONE'))

    runtime = inspector.reports['runtime']
    assert len(runtime['cases']) == 18
    expected = {(batch, repetition, observed) for batch in [1, 4, 8]
                for repetition in range(3) for observed in [False, True]}
    actual = set()
    for case in runtime['cases']:
        row = case['details']
        actual.add((row['batch'], row['repetition'], row['observed']))
        assert row['ticks'] == 720 and row['warmTicks'] == 120 and row['measuredTicks'] == 600
        assert row['limits'] == dict(coldReadyMs=budgets['coldReadyMaxMs'], closeMs=budgets['closeMaxMs'],
                                     **{key:budgets[key] for key in ('meanProcessCpuMsPerTick',
                                        'runtimePeakRssMiB', 'warmRssGrowthMiB', 'simulationP95Ms', 'simulationP99Ms')})
        for metric in ('meanProcessCpuMsPerTick', 'runtimePeakRssMiB', 'warmRssGrowthMiB'):
            add('runtime', metric, row[metric], case['id'])
        add('runtime', 'coldReadyMaxMs', row['coldReadyMs'], case['id'])
        add('runtime', 'closeMaxMs', row['closeMs'], case['id'])
        if row['observed']:
            for metric in ('simulationP95Ms', 'simulationP99Ms'):
                add('runtime', metric, row[metric], case['id'])
    assert actual == expected
    for key, dpi in [('player100', 1), ('player150', 1.5), ('player200', 2)]:
        report = inspector.reports[key]
        assert len(report['cases']) == 3
        assert {c['details']['repetition'] for c in report['cases']} == {0, 1, 2}
        for case in report['cases']:
            row = case['details']
            assert row['dpi'] == dpi and row['frames'] == 1320 and row['measuredFrames'] == 600
            assert row['composedWarmFrames'] == 120 and row['composedMeasuredFrames'] == 600
            assert row['limits'] == budgets
            for metric, value in row['values'].items():
                add(key, metric, value, case['id'])
    timeline = inspector.reports['memoryTimeline']
    totals = timeline['totals']
    assert totals['repetitions'] == 3 and totals['cycles'] == 117
    assert totals['warmupCycles'] == 27 and totals['measuredCycles'] == 90
    assert totals['completedFrames'] == 14040 and totals['measuredFrames'] == 10800
    assert totals['audioPairs'] == 3744 and totals['timelineMissingSkippedLateOverlong'] == 0
    peaks, growth = [], []
    for repetition in timeline['repetitions']:
        peaks.append(repetition['sampledPeakMiB'])
        for series in repetition['postCloseSameDpiSeries'].values():
            assert len(series) == 10
            growth.extend(row['rssGrowthMiB'] for row in series)
    for index, value in enumerate(peaks):
        add('memoryTimeline', 'studioViewportPeakRssMiB', value, f'sampled-repetition-{index + 1}')
    assert amendment['sampling']['warmupCycles'] == 9 and amendment['sampling']['measuredCycles'] == 30
    assert amendment['verdicts']['rssAlertMiB'] == 32
    calibration = inspector.reports['memoryCalibration']
    missing = [dict(id='studio-memory-trend-calibration', status='NOT_RUN',
                    reason=calibration['status'], numericTolerance=calibration['numericTolerance']),
               dict(id='studio-GPU-main-pass-time', status='NOT_RUN', budgetMs=budgets['gpuMainPassP95Ms'],
                    reason='GPU allocation/counter capture does not measure default Studio per-frame GPU duration.'),
               dict(id='complete-counter-option-numeric-neutrality', status='INCOMPLETE',
                    reason=inspector.reports['integration']['fullMeasurementNeutrality']),
               dict(id='physical-second-output', status='DEFERRED_NOT_RUN',
                    reason='Direct owner deferral; not an exclusion or numeric acceptance.')]
    coverage = []
    for metric, limit in budgets.items():
        rows = [row for row in observations if row['metric'] == metric]
        coverage.append(dict(metric=metric, budget=limit, observations=len(rows),
                             status='PARTIAL_RECORDED_SCOPE' if rows else 'NOT_ASSESSED_BY_THIS_ENTRY',
                             requiredRemaining='Every applicable frozen host/window/work scope must be current and complete.'))
    work = [dict(metric=key, expected=value, status='NOT_ASSEMBLED_FOR_WHOLE_QUALIFICATION')
            for key, value in contract['work'].items()]
    fp = [dict(id=rule, status='NOT_ASSEMBLED_FOR_WHOLE_QUALIFICATION')
          for rule in inspector.policy['applicableFpRules']]
    return dict(observations=observations, budgetCoverage=coverage, workCoverage=work, fpCoverage=fp,
                failedNumerics=[row for row in observations if row['recordedBudgetStatus'] == 'FAIL'],
                missing=missing, memoryAlert=dict(status='ALERT' if max(growth) > 32 else 'NO_ALERT',
                    maxSameDpiGrowthMiB=max(growth), limitMiB=32, hardQualificationFailure=False,
                    interpretation='Owner-approved investigation alert. Numeric calibration is still required.'),
                numericQualification='NOT_RUN')


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--map', default=CONFIG)
    args = parser.parse_args()
    policy = read(args.map)
    assert policy['identity'] == 'r16-closing-acceptance-map/1'
    inspector = Inspector(policy)
    assert inspector.bind(policy['criteria']) == policy['criteriaSha256']
    for key in policy['receipts']:
        inspector.inspect(key)
    print(json.dumps(dict(stage='RECEIPT_BINDINGS_INSPECTED', receipts=len(inspector.rows),
                          uniqueBindings=len(inspector.hashes))), flush=True)
    plan = read(policy['plan'])
    round16 = next(r for r in plan['rounds'] if r['code'] == 'R16')
    status = read(policy['statusSource'])
    measurement = read(policy['measurement'])
    amendment = read(policy['memoryAmendment'])
    deferral = read(policy['physicalDeferral'])
    assert round16['identity'] == 'r16-game-ui-audio/1'
    assert round16['fixedTaskCount'] == 6 and round16['fixedCaseCount'] == 24
    assert status['identity'] == round16['identity']
    assert status['qualification'] == 'NOT_RUN'
    assert deferral['status'] == 'TEMPORARILY_DEFERRED_BY_OWNER'
    expected_ids = [f'P86-02-C{i}' for i in range(1, 5)]
    closing = next(task for task in round16['tasks'] if task['id'] == 'P86-02')
    assert [case['id'] for case in closing['cases']] == expected_ids
    original_rows = prerequisites(round16)
    audio = inspector.reports['audio']
    integration = inspector.reports['integration']
    assert [c['status'] for c in audio['cases']] == ['PASS', 'PASS', 'FAIL', 'PASS']
    assert not integration['formalAdmission'] and integration['qualification'] == 'NOT_RUN'
    numeric_report = measurements(inspector, measurement, amendment)
    c1_issues = [dict(task=row['task'], issues=row['issues']) for row in original_rows if row['issues']]
    c1_issues += [dict(case=c['id'], status=c['status']) for c in audio['cases'] if c['status'] != 'PASS']
    c3_issues = [dict(receipt=key, sourceChanges=len(row['currentlyChangedSources']),
                     artifactChanges=len(row['changedArtifacts']))
                 for key, row in inspector.rows.items()
                 if row['changedArtifacts'] or (row['currentlyChangedSources'] and key in policy['requiredCurrentReceipts'])]
    # An ignored device/fixture is never automatically admitted or excluded.
    rust = inspector.reports['rust']
    ignored = rust['ignored']
    assert len(ignored) == 112
    c3_issues.append(dict(id='original-Rust-device-fixture-ignores', count=len(ignored),
                          status='UNACCEPTED_APPLICABILITY_REVIEW_REQUIRED'))
    cases = [
        dict(id=expected_ids[0], status='FAIL' if c1_issues else 'PASS',
             details=dict(prerequisites=original_rows, issues=c1_issues,
                          physicalSwitch='DEFERRED_NOT_RUN', integrationScope='FUNCTIONAL_SUPPORT_ONLY')),
        dict(id=expected_ids[1], status='FAIL' if numeric_report['failedNumerics']
             or any(row['status'] != 'PASS' for row in numeric_report['missing']
                    + numeric_report['budgetCoverage'] + numeric_report['workCoverage'] + numeric_report['fpCoverage'])
             else 'PASS', details=numeric_report),
        dict(id=expected_ids[2], status='FAIL' if c3_issues else 'PASS',
             details=dict(issues=c3_issues, receiptInventory='receipt-bindings.json',
                          originalCaseIdentitiesPreserved=True, originalRustIgnores=ignored,
                          historicalFailuresRetained=policy['retainedFailures'])),
    ]
    delivery = []
    for layer in ('engine', 'compiler', 'guest', 'studio', 'player'):
        delivery.append(dict(layer=layer, integrationReceipt=policy['receipts']['integration']['path'],
                             scope='Current functional P86 support; full R16 qualification incomplete.',
                             status='FUNCTIONAL_SUPPORT_NOT_ROUND_ACCEPTANCE'))
    c4_fail = any(case['status'] != 'PASS' for case in cases)
    cases.append(dict(id=expected_ids[3], status='FAIL' if c4_fail else 'PASS',
                      details=dict(deliveryMatrix=delivery, accepted=plan['accepted'],
                                   roundAccepted=round16['accepted'], ownerAccepted=round16['ownerAccepted'],
                                   ownerConfirmation='SEPARATE_NOT_INFERRED',
                                   prerequisiteCompletion='INCOMPLETE' if c4_fail else 'COMPLETE',
                                   roadmapUpdate='NOT_PERFORMED', installationPublication='NOT_REQUESTED')))
    for path in (args.map, __file__, policy['measurement'], policy['memoryAmendment'], policy['physicalDeferral']):
        inspector.bind(path)
    base = ROOT / 'artifacts/engine-functional/R16/P86-02'
    base.mkdir(parents=True, exist_ok=True)
    out = Path(tempfile.mkdtemp(prefix='run-', dir=base))
    # Administrative ledgers are immutable snapshots, never stale current inputs
    # after recording this report's availability/supporting status.
    for path in (policy['plan'], policy['statusSource']):
        snapshot = out / Path(path).name
        snapshot.write_bytes((ROOT / path).read_bytes())
        inspector.bind(snapshot)
        inspector.hashes.pop(str((ROOT / path).resolve()), None)
    inventory = out / 'receipt-bindings.json'
    inventory.write_text(json.dumps(inspector.rows, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
    inspector.bind(inventory)
    failures = [dict(id=case['id'], message='Original closing requirements are incomplete; inspect details.')
                for case in cases if case['status'] != 'PASS']
    result = dict(version='engine-functional-evidence/1', plan=plan['identity'], round='R16',
                  identity=round16['identity'], task='P86-02', scope='ACCEPTANCE',
                  measurementVersion=policy['identity'], status='FAIL' if failures else 'PASS',
                  cases=cases, failures=failures, skips=[], changedInputs=[], hashes=inspector.hashes,
                  artifactHashes={str(inventory):digest(inventory)}, formalAdmission=False,
                  qualification='NOT_RUN', originalReceiptEdits=False, roadmapEdits=False,
                  selectedReceiptCount=len(inspector.rows), sourceAndArtifactBindings=len(inspector.hashes),
                  inspectionScope='Actual original closing check, with explicit incomplete coverage. Passing older numeric values alone do not qualify the whole round.',
                  command=['python', '-X', 'utf8', 'scripts/engine/check-p86-acceptance.py'])
    target = out / 'result.json'
    target.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
    print(json.dumps(dict(status=result['status'], path=str(target), cases=[c['status'] for c in cases],
                          receipts=len(inspector.rows), bindings=len(inspector.hashes),
                          numericObservations=len(numeric_report['observations']),
                          currentSourceFailures=len(c3_issues), qualification='NOT_RUN')), flush=True)
    return 1 if failures else 0


if __name__ == '__main__':
    raise SystemExit(main())
