"""Audit original R16 evidence under v2 without granting unmeasured qualification."""

import argparse
import hashlib
import json
import math
from pathlib import Path
import tempfile


ROOT = Path(__file__).resolve().parents[2]
CONTRACT = 'docs/testing/R16-ACCEPTANCE-ADAPTER-v2.json'
POLICY = 'docs/design/ENGINE-ACCEPTANCE-POLICY-v2.json'


def require(condition, message):
    if not condition:
        raise ValueError(message)


def sha(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def read(path):
    return json.loads(path.read_text(encoding='utf-8-sig'))


def numeric_observation(row, metrics):
    """The value's classification is independent of its evidence's currency."""
    metric_id = 'R16.' + row['metric']
    require(metric_id in metrics, 'unknown measured metric: ' + metric_id)
    metric = metrics[metric_id]
    value = row['value']
    require(type(value) in (float, int) and math.isfinite(value), 'nonfinite/nonnumeric observation')
    require(type(row['budget']) in (float, int) and row['budget'] == metric['legacyValue'],
            'original observation budget changed')
    require(value >= 0 or row['metric'] in ('warmRssGrowthMiB', 'postCycleRssGrowthMiB'),
            'negative non-growth observation')
    exceeds = value > metric['activeValue']
    category = metric['category']
    if category == 'DIAGNOSTIC_ALERT':
        verdict = 'ALERT' if exceeds else 'BELOW_ALERT'
    elif category == 'ALLOCATION_TARGET':
        verdict = 'ALLOCATION_EXCEEDED' if exceeds else 'WITHIN_ALLOCATION'
    else:
        verdict = 'FAIL' if exceeds else 'WITHIN_RECORDED_LIMIT'
    return dict(metric=metric_id, category=category, value=value,
                threshold=metric['activeValue'], numericVerdict=verdict,
                blockingExceeded=exceeds and metric['blocking'],
                recordedBudgetStatus=row['recordedBudgetStatus'],
                receipt=row['receipt'], label=row['label'],
                qualification='NOT_RUN', scope='RECORDED_OBSERVATION_NOT_CURRENT_PROFILE')


def layer_cases(task, report, policy, current):
    mappings = [c for c in policy['caseMapping'] if c['task'] == task]
    require([c['id'] for c in report['cases']] == [c['id'] for c in mappings], 'original cases changed')
    results = []
    for original, mapping in zip(report['cases'], mappings):
        require(original['status'] in ('PASS', 'FAIL', 'NOT_RUN', 'INCOMPLETE'), 'unexpected original verdict')
        dimensions = {}
        for dimension in mapping['dimensions']:
            if task == 'P85-02' and original['id'] == 'P85-02-C3':
                verdict = 'DEFERRED_NOT_RUN'
            elif original['status'] == 'FAIL':
                verdict = 'FAIL'
            elif not current:
                verdict = 'NOT_RUN'
            elif dimension in ('performance', 'capacity', 'delivery', 'evidence'):
                # These require measured/current profiles or complete delivery closure.
                # A legacy case PASS is not such a profile, even with identical bytes.
                verdict = 'NOT_RUN'
            else:
                verdict = original['status']
            dimensions[dimension] = verdict
        results.append(dict(id=original['id'], dimensions=dimensions, profileRefs=[],
                            originalStatus=original['status'], historicalDetails=original.get('details'),
                            originalError=original.get('error'),
                            scope='DECLARED_LEGACY_CLOSURE_ONLY_NO_TRANSITIVE_COMPLETENESS_CLAIM'))
    return results


class Bindings:
    def __init__(self):
        self.cache = {}

    def actual(self, path):
        path = path.resolve()
        if path not in self.cache:
            if not path.is_file():
                self.cache[path] = dict(sha256=None, signature=None)
            else:
                before = path.stat()
                value = sha(path)
                after = path.stat()
                require((before.st_size, before.st_mtime_ns) == (after.st_size, after.st_mtime_ns),
                        'input changed while hashing: ' + str(path))
                self.cache[path] = dict(sha256=value, signature=(after.st_size, after.st_mtime_ns))
        return self.cache[path]['sha256']

    def inspect(self, report):
        changes = []
        counts = dict(source=0, artifact=0)
        require(bool(report.get('hashes')), 'missing declared source bindings')
        for field, kind in [('hashes', 'source'), ('artifactHashes', 'artifact')]:
            require(isinstance(report.get(field, {}), dict), 'invalid binding map')
            for name, expected in report.get(field, {}).items():
                require(isinstance(expected, str) and len(expected) == 64 and
                        all(c in '0123456789abcdef' for c in expected), 'invalid digest')
                path = (ROOT / name).resolve()
                actual = self.actual(path)
                counts[kind] += 1
                if actual == expected:
                    continue
                try:
                    relative = path.relative_to(ROOT).as_posix()
                except ValueError:
                    relative = str(path)
                group = 'artifact' if kind == 'artifact' or relative.startswith('artifacts/') else (
                    'metadata' if relative.startswith(('docs/', 'lib/roadmap', 'lib/engine-development')) else 'source')
                changes.append(dict(path=relative, bindingMap=field, group=group, expected=expected,
                                    actual=actual, disposition='MISSING' if actual is None else 'CHANGED'))
        return dict(status='MATCH' if not changes else 'STALE', counts=counts, changes=changes,
                    exemptions=[], scope='EVERY_DECLARED_BINDING_NO_METADATA_EXEMPTION')

    def changed_during_run(self):
        changed = []
        for path, old in self.cache.items():
            if not path.is_file():
                if old['sha256'] is not None:
                    changed.append(str(path))
                continue
            info = path.stat()
            if old['signature'] != (info.st_size, info.st_mtime_ns) and sha(path) != old['sha256']:
                changed.append(str(path))
        return changed


def audit(task, contract, policy, bindings):
    selection = contract['selected'][task]
    source = ROOT / selection['path']
    require(bindings.actual(source) == selection['sha256'], 'selected original receipt changed')
    report = read(source)
    require(report['task'] == task and report['round'] == 'R16' and
            report['plan'] == 'engine-functional-r11-r18/1', 'wrong evidence identity')
    require([c['id'] for c in report['cases']] == selection['caseIds'], 'selected case identities changed')
    inventory = bindings.inspect(report)
    current = inventory['status'] == 'MATCH' and not report.get('changedInputs') and not report.get('skips')
    layered = layer_cases(task, report, policy, current)
    observations = []
    if task == 'P86-02':
        metrics = {m['id']: m for m in policy['metrics']}
        detail = report['cases'][1]['details']
        observations = [numeric_observation(row, metrics) for row in detail['observations']]
    return dict(task=task, status='FAIL' if any(c['originalStatus'] == 'FAIL' for c in layered) else 'INCOMPLETE',
                originalReceipt=selection, originalStatus=report['status'], bindingAudit=inventory,
                policyCases=layered, observations=observations,
                originalFailures=report.get('failures', []), originalSkips=report.get('skips', []),
                originalChangedInputs=report.get('changedInputs', []),
                currentProfileStatus='NOT_RUN', qualification='NOT_RUN', formalAdmission=False)


def attach_memory_profile(result, reference, profile):
    """Attach exact measured subdimensions without promoting an original case."""
    require(profile.get('identity') == 'r16-current-timeline-numeric-profile/1' and
            profile.get('status') == 'CURRENT_SCOPED_MEMORY_PROFILE', 'unsupported current profile')
    require(profile.get('scope') == 'CURRENT_STUDIO_MIXED_LIFECYCLE_MEMORY_ONLY' and
            profile.get('qualification') == 'INCOMPLETE' and profile.get('formalAdmission') is False,
            'partial profile cannot claim whole qualification')
    selected = {'P85-02': 'P85-02-C4', 'P86-01': 'P86-01-C4', 'P86-02': 'P86-02-C2'}
    require(result['task'] in selected, 'unsupported profile task')
    matches = [row for row in result['policyCases'] if row['id'] == selected[result['task']]]
    require(len(matches) == 1 and not matches[0]['profileRefs'], 'missing or duplicate profile target')
    require(isinstance(profile.get('numericFailures'), list) and isinstance(profile.get('diagnosticAlerts'), list),
            'missing numeric profile findings')
    matches[0]['profileRefs'].append(dict(**reference, identity=profile['identity'], scope=profile['scope'],
        coveredMetrics=['R16.studioViewportPeakRssMiB', 'R16.closeMaxMs', 'R16.postCycleRssGrowthMiB'],
        coverage='CURRENT_STUDIO_MIXED_LIFECYCLE_SUBDIMENSIONS_ONLY', qualification='INCOMPLETE'))
    result['currentProfileFindings'] = dict(numericFailures=profile['numericFailures'], diagnosticAlerts=profile['diagnosticAlerts'])
    result['currentProfileStatus'] = 'SCOPED_PROFILE_NUMERIC_FAILURE' if profile['numericFailures'] else 'SCOPED_PROFILE_AVAILABLE_QUALIFICATION_INCOMPLETE'
    if profile['numericFailures']:
        result['status'] = 'FAIL'


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--task', choices=['P85-02', 'P86-01', 'P86-02', 'all'], default='all')
    parser.add_argument('--memory-v3-manifest', type=Path,
                        help='Execute adopted memory budgets from new raw runs and attach only to P86-02-C2; never promotes whole qualification.')
    parser.add_argument('--current-memory-profile', action='store_true',
                        help='Recompute and attach the frozen current Studio timeline subprofile; never promotes whole qualification.')
    parser.add_argument('--current-functional-profiles', action='store_true',
                        help='Validate current audio/integration receipts and attach scoped functional evidence; preserve legacy failures and missing qualification.')
    parser.add_argument('--memory-trend-manifest', type=Path,
                        help='Compare independently frozen calibration and subsequent raw trend runs; never promotes whole qualification.')
    args = parser.parse_args()
    bindings = Bindings()
    contract = read(ROOT / CONTRACT)
    policy = read(ROOT / POLICY)
    require(policy['identity'] == 'engine-acceptance-policy/2', 'unexpected active policy')
    plan = read(ROOT / policy['plan'])
    require(plan['policy']['acceptancePolicy'] == POLICY, 'inactive policy')
    from memory_acceptance_policy import load_active_policy
    memory_policy = load_active_policy(plan)
    require(bindings.actual(ROOT / contract['baseline']) == contract['baselineSha256'], 'baseline changed')
    own_sources = [CONTRACT, POLICY, policy['plan'], 'scripts/engine/check-r16-acceptance-v2.py']
    before = {path: bindings.actual(ROOT / path) for path in own_sources}
    for path, expected in memory_policy['hashes'].items():
        require(bindings.actual(Path(path)) == expected, 'Changed active memory policy input: ' + path)
        before[path] = expected
    base = ROOT / 'artifacts/engine-functional/r16-acceptance-v2'
    base.mkdir(parents=True, exist_ok=True)
    target = Path(tempfile.mkdtemp(prefix='run-', dir=base)) / 'result.json'
    profile = None
    functional_profile = None
    trend_profile = None
    memory_v3 = None
    if args.memory_v3_manifest:
        require(args.task in ('all', 'P86-02'), 'v3 memory evidence targets P86-02-C2 only')
        from r16_memory_v3_adapter import load_input, attach as attach_memory_v3
        memory_v3 = load_input(args.memory_v3_manifest)
        memory_v3_path = target.parent / 'active-memory-v3.json'
        memory_v3_path.write_text(json.dumps(memory_v3, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
        memory_v3_ref = dict(path=memory_v3_path.relative_to(ROOT).as_posix(), sha256=sha(memory_v3_path))
        for path, expected in memory_v3['hashes'].items():
            require(bindings.actual(Path(path)) == expected, 'Changed v3 memory input: ' + path)
        before.update(memory_v3['hashes'])
    if args.memory_trend_manifest:
        from r16_trend_dispatch import load_manifest, attach as attach_trend
        trend_profile = load_manifest(args.memory_trend_manifest)
        trend_path = target.parent / 'bounded-trend-profile.json'
        trend_path.write_text(json.dumps(trend_profile, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
        trend_ref = dict(path=trend_path.relative_to(ROOT).as_posix(), sha256=sha(trend_path))
        for path, expected in trend_profile['hashes'].items():
            require(bindings.actual(Path(path)) == expected, 'Changed trend profile input: ' + path)
        before.update(trend_profile['hashes'])
    if args.current_functional_profiles:
        from r16_current_functional_profile import build_profile as build_functional_profile, attach_profile, CONTRACT as FUNCTIONAL_CONTRACT
        for path in [FUNCTIONAL_CONTRACT, ROOT / 'scripts/engine/r16_current_functional_profile.py']:
            before[str(path.relative_to(ROOT))] = bindings.actual(path)
        try:
            functional_profile = build_functional_profile(bindings)
        except Exception as error:
            (target.parent / 'functional-profile-failure.json').write_text(json.dumps(dict(
                status='FAIL_FUNCTIONAL_PROFILE_ADMISSION', error=str(error), hashes=before,
                qualification='NOT_RUN', formalAdmission=False), indent=2) + '\n', encoding='utf-8')
            raise
        functional_path = target.parent / 'current-functional-profiles.json'
        functional_path.write_text(json.dumps(functional_profile, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
        functional_ref = dict(path=functional_path.relative_to(ROOT).as_posix(), sha256=sha(functional_path))
    if args.current_memory_profile:
        from r16_timeline_numeric_profile import build_profile, CONTRACT as PROFILE_CONTRACT
        profile = build_profile(bindings)
        profile_path = target.parent / 'current-memory-profile.json'
        profile_path.write_text(json.dumps(profile, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
        profile_ref = dict(path=profile_path.relative_to(ROOT).as_posix(), sha256=sha(profile_path))
        for path in [PROFILE_CONTRACT, ROOT / 'scripts/engine/r16_timeline_numeric_profile.py',
                     ROOT / 'scripts/engine/r16_raw_profile_evaluator.py']:
            before[str(path.relative_to(ROOT))] = bindings.actual(path)
    selected = list(contract['selected']) if args.task == 'all' else [args.task]
    results = []
    for task in selected:
        result = audit(task, contract, policy, bindings)
        if profile is not None:
            attach_memory_profile(result, profile_ref, profile)
        if functional_profile is not None:
            attach_profile(result, functional_ref, functional_profile)
        if trend_profile is not None:
            attach_trend(result, trend_ref, trend_profile)
        if memory_v3 is not None and task == 'P86-02':
            attach_memory_v3(result, memory_v3_ref, memory_v3)
        results.append(result)
        print(json.dumps(dict(task=task, status=result['status'],
                              bindingChanges=len(result['bindingAudit']['changes'])), ensure_ascii=False), flush=True)
    changed = bindings.changed_during_run()
    output = dict(identity='r16-current-v2-evidence-audit/1', scope='CURRENT_BINDINGS_AND_LAYERED_READINESS',
                  acceptancePolicy=dict(identity=policy['identity'], sha256=before[POLICY]),
                  memoryAcceptancePolicy=memory_policy['reference'],
                  memoryQualificationReadiness=memory_policy['readiness'],
                  status='FAIL' if changed or any(r['status'] == 'FAIL' for r in results) else 'INCOMPLETE',
                  tasks=results, changedInputs=changed, hashes=before,
                  inspectedUniqueFiles=len(bindings.cache), qualification='NOT_RUN', formalAdmission=False,
                  limitations=['Declared legacy binding maps are inspected, not a proof of complete new transitive closure.',
                               'No current numeric profile is inferred from old observations or a missing calibration.',
                               'No source projection, original receipt edits, device action or formal progress mutation.'])
    if profile is not None:
        output['currentMemoryProfile'] = profile_ref
        output['scope'] = 'LAYERED_READINESS_WITH_CURRENT_SCOPED_MEMORY_NUMERICS'
    if memory_v3 is not None:
        output['activeMemoryProfile'] = memory_v3_ref
    if trend_profile is not None:
        output['boundedTrendProfile'] = trend_ref
    if functional_profile is not None:
        output['currentFunctionalProfile'] = functional_ref
        output['scope'] = 'LAYERED_READINESS_WITH_CURRENT_SCOPED_FUNCTIONAL_EVIDENCE'
        if profile is not None:
            output['scope'] += '_AND_MEMORY_NUMERICS'
        output['limitations'][-1] = 'Only the previously validated exact Workbench repair mapping is admitted for selected functional scopes; historical binaries remain historical. No performance projection, device action or formal progress mutation.'
    target.write_text(json.dumps(output, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps(dict(receipt=target.relative_to(ROOT).as_posix(), status=output['status'],
                          uniqueBindings=output['inspectedUniqueFiles'], changedDuringRun=len(changed))))
    return 1  # This adapter supplies readiness; qualification profiles are not implemented.


if __name__ == '__main__':
    raise SystemExit(main())
