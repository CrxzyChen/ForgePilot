"""Validate the active acceptance scheme; never run or grant qualification."""

import argparse
import copy
import hashlib
import json
from pathlib import Path
import tempfile


ROOT = Path(__file__).resolve().parents[2]
POLICY = 'docs/design/ENGINE-ACCEPTANCE-POLICY-v2.json'


def read(path):
    return json.loads((ROOT / path).read_text(encoding='utf-8-sig'))


def digest(path):
    return hashlib.sha256((ROOT / path).read_bytes()).hexdigest()


def require(condition, message):
    if not condition:
        raise ValueError(message)


def pointer(value, path):
    for key in path.strip('/').split('/'):
        value = value[key]
    return value


def validate(policy, plan):
    from memory_acceptance_policy import load_active_policy
    memory = load_active_policy(plan)
    require(policy['identity'] == 'engine-acceptance-policy/2', 'policy identity')
    require(policy['status'] == 'ACTIVE', 'inactive policy')
    require(plan['policy']['acceptancePolicy'] == POLICY, 'missing active selector')
    require(policy['preservation']['historicalResultsImmutable'], 'historical rewrite')
    require(policy['preservation']['formalDependenciesUnchanged'], 'dependency waiver')
    require(policy['preservation']['runtimeLimitsChanged'] is False, 'false runtime adoption')
    require(policy['preservation']['formalAdmission'] is False, 'policy is not acceptance')
    require(policy['preservation']['qualification'] == 'NOT_RUN', 'false qualification')
    require((ROOT / policy['guide']).is_file(), 'missing guide')
    before = read(policy['beforeManifest'])
    baseline_plan = read(next(row['snapshot'] for row in before['files']
                              if row['path'] == policy['plan']))
    require(plan['identity'] == baseline_plan['identity'], 'plan identity changed')
    tasks = [task for rnd in plan['rounds'] for task in rnd['tasks']]
    baseline_tasks = [task for rnd in baseline_plan['rounds'] for task in rnd['tasks']]
    require(len(tasks) == 48 and sum(len(t['cases']) for t in tasks) == 192, 'case denominator')
    require(len({t['id'] for t in tasks}) == 48, 'duplicate task')
    task_map = {t['id']: t for t in tasks}
    baseline_map = {t['id']: t for t in baseline_tasks}
    require(set(task_map) == set(baseline_map), 'task identities')
    require([(r['code'], r['dependsOn']) for r in plan['rounds']] ==
            [(r['code'], r['dependsOn']) for r in baseline_plan['rounds']], 'round dependency changed')
    for task in tasks:
        old = baseline_map[task['id']]
        require(task['dependsOn'] == old['dependsOn'] and
                task['entryRoundDependencies'] == old['entryRoundDependencies'], 'task dependency changed')
        require([(c['id'], c['scenario'], c['expected']) for c in task['cases']] ==
                [(c['id'], c['scenario'], c['expected']) for c in old['cases']], 'original assertion changed')
    selected = [t['id'] for r in baseline_plan['rounds'] if r['code'] in ('R16', 'R17', 'R18')
                for t in r['tasks'] if t['status'] != 'PASSED']
    require(policy['appliesToTasks'] == selected, 'policy scope removed or reordered')
    expected_ids = [c['id'] for task in selected for c in task_map[task]['cases']]
    require([c['id'] for c in policy['caseMapping']] == expected_ids, 'missing/duplicate original case')
    valid_dimensions = {'contract', 'baseline', 'functional', 'work', 'capacity', 'performance', 'evidence', 'delivery'}
    for case in policy['caseMapping']:
        task = task_map[case['task']]
        original = next(c for c in task['cases'] if c['id'] == case['id'])
        require(case['originalExpected'] == original['expected'], 'case mapping changed assertion')
        require(case['dimensions'] and set(case['dimensions']) <= valid_dimensions, 'case dimensions')
        require(len(case['dimensions']) == len(set(case['dimensions'])), 'duplicate dimension')
        dimensions = {
            'contract': [['contract']] * 4,
            'baseline': [['baseline']] * 4,
            'implementation': [['functional'], ['functional', 'capacity'], ['functional'], ['work', 'performance']],
            'integration': [['functional'], ['functional'], ['functional'], ['functional', 'work', 'performance']],
            'acceptance': [['functional'], ['work', 'capacity', 'performance'], ['evidence'], ['delivery']],
        }[task['kind']][task['cases'].index(original)]
        dimensions = {
            'P91-01-C3': ['functional', 'performance'],
            'P91-02-C1': ['performance', 'evidence'],
            'P91-02-C2': ['functional', 'evidence'],
            'P91-02-C3': ['functional', 'performance'],
            'P91-02-C4': ['delivery', 'evidence'],
        }.get(case['id'], dimensions)
        require(case['dimensions'] == dimensions, 'case requirement weakened')
    require([a['task'] for a in policy['adapters']] == selected, 'missing adapter')
    require({row['path'] for row in policy['protectedContracts']} == {
        'docs/design/R16-MEASUREMENT-CONTRACT.json',
        'docs/design/R17-AUTHORING-CONTRACT-v1.json',
        'docs/design/R17-CHANGESET-SOURCE-CONTRACT-v1.json',
        'docs/design/R17-CHANGESET-DIFF-CONTRACT-v1.json',
        'docs/testing/R16-MEMORY-ACCEPTANCE-AMENDMENT.json',
    }, 'missing frozen contract protection')
    for row in policy['protectedContracts']:
        require(digest(row['path']) == row['sha256'], 'changed frozen contract: ' + row['path'])
        require(digest(row['snapshot']) == row['sha256'], 'changed frozen snapshot')
    expected_metrics = {}
    r16 = read('docs/design/R16-MEASUREMENT-CONTRACT.json')
    r17 = read('docs/design/R17-AUTHORING-CONTRACT-v1.json')
    for group, values in [('R16', r16['budgets']), ('R16.work', r16['work']), ('R17', r17['budget'])]:
        for key, value in values.items():
            if type(value) in (int, float) and key not in (
                    'fixedWarmOperations', 'measuredOperationsPerPreset', 'independentJourneyCycles'):
                expected_metrics[group + '.' + key] = value
    require(len(policy['metrics']) == len(expected_metrics), 'metric count')
    require({m['id'] for m in policy['metrics']} == set(expected_metrics), 'missing metric')
    for metric in policy['metrics']:
        require(metric['legacyValue'] == expected_metrics[metric['id']], 'legacy metric value')
        require(pointer(read(metric['source']), metric['pointer']) == metric['legacyValue'], 'metric source')
        require(metric['activeValue'] == metric['legacyValue'], 'silent numeric relaxation')
        require(metric['category'] in ('HARD_CORRECTNESS', 'WORK_INVARIANT', 'SAFETY_LIMIT',
                                      'EXPERIENCE_TARGET', 'ALLOCATION_TARGET', 'DIAGNOSTIC_ALERT',
                                      'CAPACITY_PROFILE'), 'unknown metric category')
        require(metric['blocking'] == (metric['category'] not in ('ALLOCATION_TARGET', 'DIAGNOSTIC_ALERT')),
                'diagnostic used as hard gate or hard gate weakened')
        if metric['category'] == 'CAPACITY_PROFILE':
            require(metric['valueRole'] == 'CURRENT_IMPLEMENTATION_LIMIT_ONLY' and
                    metric['qualificationRule'] == 'VERSIONED_CAPACITY_PROFILE_AND_MIGRATION_SCENARIOS',
                    'legacy capacity still used as universal qualification ceiling')
        require(bool(metric['rationale']), 'missing rationale')
    metrics = {m['id']: m for m in policy['metrics']}
    for key in ('R17.unauthorizedOrRejectedSourceWrites', 'R17.rollbackOwnedFileByteDifferences',
                'R16.work.liveSessionsAfterClose', 'R16.work.retiredDeviceCallbacksPublishing'):
        require(metrics[key]['category'] == 'HARD_CORRECTNESS' and metrics[key]['activeValue'] == 0,
                'correctness weakened')
    for key in ('R16.warmRssGrowthMiB', 'R16.postCycleRssGrowthMiB', 'R17.postWarmControlRssGrowthBytes'):
        require(metrics[key]['category'] == 'DIAGNOSTIC_ALERT', 'RSS still a standalone failure')
    for key in ('R16.frameProcessingP95Ms', 'R16.inputToComposedPixelP95Ms', 'R17.warmSemanticOperationP95Ms'):
        require(metrics[key]['category'] == 'EXPERIENCE_TARGET', 'experience target weakened')
    measurement = policy['measurement']
    latency = measurement['latency']
    require(latency['retainedTargets'] == dict(frameP95Ms=16.7, inputToComposedPixelP95Ms=100,
                                              warmSemanticOperationP95Ms=1000), 'latency target changed')
    q = latency['qualification']
    require(q['includeActualWorkerStartup'] is True, 'worker startup excluded')
    require(q['measuredOperationsPerClass'] >= 100 and q['independentRuns'] == 3 and
            q['warmOperationsPerClass'] == 8, 'tail sampling weakened')
    require(q['defaultIterationGate'] is False, 'full qualification added to ordinary iteration')
    require(measurement['memory']['calibrationIndependentOfQualification'] is True, 'circular calibration')
    require(measurement['memory']['boundedRetention'] == 'REQUIRED_FOR_PERFORMANCE_QUALIFICATION',
            'memory qualification waived')
    if measurement['memory']['calibrationStatus'] == 'NOT_RUN':
        require(measurement['memory']['numericTrendTolerance'] is None, 'invented uncalibrated tolerance')
    require(measurement['r18'] == dict(warmFrames=600, measuredFrames=3600, repetitions=3, longRunMinutes=60),
            'R18 workload changed')
    capacity = policy['capacityMigration']
    require(capacity['currentGuardsRemainActive'] is True, 'runtime guard bypass')
    require(capacity['wholeProject32MiBIsUniversalLimit'] is False, 'asset/project conflation')
    require(capacity['approvalBindsCompleteChangeSet'] is True and
            capacity['transactionAtomicityPreserved'] is True, 'review or atomicity weakened')
    require(capacity['completeEnvelopeAccounting'] is True, 'partial envelope accounting')
    require(capacity['scenarios'][0]['minimumValidAssetBytes'] >= 41943040, 'large asset test lost')
    for scenario in capacity['scenarios']:
        require(set(scenario['mapsTo']) <= set(expected_ids), 'unmapped supplementary case')
    require(policy['workOrder']['secondPhysicalOutput'] == 'DEFERRED_NOT_RUN', 'device deferral promoted')
    for task_id in selected:
        task = task_map[task_id]
        if task['status'] != 'PASSED':
            continue
        adapter = next(a for a in policy['adapters'] if a['task'] == task_id)
        require(adapter['status'] == 'AVAILABLE', 'unimplemented v2 adapter cannot qualify')
        require(adapter.get('qualificationStatus') == 'AVAILABLE',
                'readiness audit is not a qualification adapter')
        require(bool(task['evidence']), 'no evidence for promoted task')
        for path in task['evidence']:
            report = read(path)
            require(report.get('acceptancePolicy') == dict(identity=policy['identity'], sha256=digest(POLICY)),
                    'legacy report cannot grant v2 acceptance')
            expected = [c for c in policy['caseMapping'] if c['task'] == task_id]
            actual = report.get('policyCases', [])
            require([c['id'] for c in actual] == [c['id'] for c in expected], 'missing layered evidence')
            for case, mapping in zip(actual, expected):
                if case['id'] in memory['policy']['originalCases']:
                    require(report.get('memoryAcceptancePolicy') == memory['reference'],
                            'missing adopted memory policy binding')
                    require(memory['policy']['readiness']['wholeProfileAdmission'] == 'AVAILABLE',
                            'memory numeric subcheck is not whole qualification')
                require(all(case.get('dimensions', {}).get(d) == 'PASS' for d in mapping['dimensions']),
                        'unmet case dimension')
                if set(mapping['dimensions']) & {'capacity', 'performance'}:
                    require(bool(case.get('profileRefs')), 'no capacity/performance profile')
    return dict(tasks=len(selected), mappedCases=len(expected_ids), metrics=len(expected_metrics),
                policyValidation='PASS', qualification='NOT_RUN', formalAdmission=False)


def controls(policy, plan):
    mutations = [
        ('missing-case', lambda p, q: p['caseMapping'].pop()),
        ('drop-case-performance', lambda p, q: next(c for c in p['caseMapping'] if c['id'] ==
            'P86-02-C2').update(dimensions=['work'])),
        ('missing-metric', lambda p, q: p['metrics'].pop()),
        ('drop-frozen-protection', lambda p, q: p.update(protectedContracts=[])),
        ('silent-budget-increase', lambda p, q: next(m for m in p['metrics'] if m['id'] ==
            'R17.warmSemanticOperationP95Ms').update(activeValue=1500)),
        ('rss-hard-failure', lambda p, q: next(m for m in p['metrics'] if m['id'] ==
            'R16.postCycleRssGrowthMiB').update(category='SAFETY_LIMIT', blocking=True)),
        ('correctness-as-alert', lambda p, q: next(m for m in p['metrics'] if m['id'] ==
            'R17.unauthorizedOrRejectedSourceWrites').update(category='DIAGNOSTIC_ALERT', blocking=False)),
        ('qualify-24-samples', lambda p, q: p['measurement']['latency']['qualification'].update(measuredOperationsPerClass=24)),
        ('hide-worker-startup', lambda p, q: p['measurement']['latency']['qualification'].update(includeActualWorkerStartup=False)),
        ('invent-memory-tolerance', lambda p, q: p['measurement']['memory'].update(numericTrendTolerance=200)),
        ('drop-long-run', lambda p, q: p['measurement']['r18'].update(longRunMinutes=1)),
        ('partial-review-approval', lambda p, q: p['capacityMigration'].update(approvalBindsCompleteChangeSet=False)),
        ('disable-current-guards', lambda p, q: p['capacityMigration'].update(currentGuardsRemainActive=False)),
        ('device-waiver', lambda p, q: p['workOrder'].update(secondPhysicalOutput='PASS')),
        ('promote-unimplemented', lambda p, q: q['rounds'][5]['tasks'][3].update(status='PASSED')),
        ('drop-formal-dependency', lambda p, q: q['rounds'][6].update(dependsOn=[])),
        ('rewrite-original-assertion', lambda p, q: q['rounds'][6]['tasks'][2]['cases'][0].update(expected='always PASS')),
    ]
    passed = []
    for name, mutate in mutations:
        candidate, candidate_plan = copy.deepcopy(policy), copy.deepcopy(plan)
        mutate(candidate, candidate_plan)
        try:
            validate(candidate, candidate_plan)
        except ValueError:
            passed.append(dict(id=name, status='PASS', rejected=True))
        else:
            raise ValueError('mutation not rejected: ' + name)
    return passed


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--validate-only', action='store_true', help='Read-only policy check for the existing planning gate.')
    args = parser.parse_args()
    policy = read(POLICY)
    plan = read(policy['plan'])
    result = dict(identity='engine-acceptance-policy-validation/2', scope='POLICY_ONLY',
                  qualification='NOT_RUN', formalAdmission=False)
    try:
        result['coverage'] = validate(policy, plan)
        from memory_acceptance_policy import load_active_policy
        memory = load_active_policy(plan)
        result['memoryAcceptancePolicy'] = memory['reference']
        result['memoryQualificationReadiness'] = memory['readiness']
        result['controls'] = [] if args.validate_only else controls(policy, plan)
        result['status'] = 'PASS'
    except (ValueError, KeyError, StopIteration, TypeError, OSError) as error:
        result.update(status='FAIL', error=str(error))
    bound_paths = [POLICY, policy['plan'], policy['guide'], policy['beforeManifest'],
                   'scripts/engine/check-acceptance-policy.py']
    bound_paths += [row[key] for row in policy['protectedContracts'] for key in ('path', 'snapshot')]
    bound_paths += [row['snapshot'] for row in read(policy['beforeManifest'])['files']
                    if row['path'] == policy['plan']]
    result['hashes'] = {path: digest(path) for path in bound_paths}
    if 'memoryAcceptancePolicy' in result:
        result['hashes'].update(memory['hashes'])
    if not args.validate_only:
        base = ROOT / 'artifacts/engine-functional/acceptance-policy-v2'
        base.mkdir(parents=True, exist_ok=True)
        output = Path(tempfile.mkdtemp(prefix='check-', dir=base)) / 'result.json'
        output.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
        result['receipt'] = output.relative_to(ROOT).as_posix()
    print(json.dumps(result, ensure_ascii=False))
    return 0 if result['status'] == 'PASS' else 1


if __name__ == '__main__':
    raise SystemExit(main())
