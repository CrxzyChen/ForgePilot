"""Execute P91-02-C2 rejection controls; these inputs are not device captures."""
import copy
import hashlib
import json
from pathlib import Path
import tempfile
import traceback

from r18_qualification_preflight import CONTRACT, ROOT, contract, evaluate


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def main():
    frozen = contract()
    policy_path = ROOT / 'docs/design/ENGINE-ACCEPTANCE-POLICY-v2.json'
    policy = json.loads(policy_path.read_text(encoding='utf-8'))
    original = next(row for row in frozen['originalCases'] if row['id'] == 'P91-02-C2')
    mapping = next(row for row in policy['caseMapping'] if row['id'] == original['id'])
    assert mapping['dimensions'] == ['functional', 'evidence']
    assert mapping['originalExpected'] == original['expected']
    profile = {'identity': 'r18-qualification-preflight-input/1', 'kind': 'CONTROL',
               'fixture': frozen['fixture'], 'sampling': frozen['sampling'],
               'budgets': frozen['budgets'], 'failures': [], 'requiredSkips': [], 'cells': []}
    for host in ('Studio', 'Player'):
        for preset in frozen['fixture']['presets']:
            for repetition in range(1, frozen['sampling']['repetitions'] + 1):
                frames = [{'tick': index + 601, 'presentId': str(index),
                           'frameMs': 16.7, 'simulationMs': 16.7,
                           'gpu': {'presentId': str(index), 'startMs': index * 20,
                                   'endMs': index * 20 + 9}}
                          for index in range(3600)]
                limits = {row['id'].split('.', 1)[1]: row['activeValue'] for row in frozen['budgets']['metrics']}
                series = {name: [limits[name]] for name in
                          ['coldReadyMaxMs', 'closeMaxMs', 'runtimePeakRssMiB',
                           'studioViewportPeakRssMiB' if host == 'Studio' else 'playerPeakRssMiB']}
                series.update({name: [limit] for name, limit in frozen['budgets']['capacities'].items()})
                series.update({name: [limit] for name, limit in frozen['budgets']['workload'].items()})
                profile['cells'].append({'host': host, 'preset': preset,
                                        'repetition': repetition, 'frames': frames,
                                        'series': series, 'cpuBatches': [{'cpuMicros': 9000, 'ticks': 1}, {'cpuMicros': 9000, 'ticks': 9}],
                                        'inputs': [{'id': 'physical-control', 'origin': 'physical',
                                                    'presentId': '0', 'startMs': 0, 'composedMs': 100}]})
    base = ROOT / 'artifacts/engine-functional/r18-qualification-rejection'
    base.mkdir(parents=True, exist_ok=True)
    output = Path(tempfile.mkdtemp(prefix='checks-', dir=base))
    (output / 'control-input.json').write_text(json.dumps(profile, separators=(',', ':')), encoding='utf-8')
    cases = []

    def run(identifier, patches, expected=None):
        candidate = copy.deepcopy(profile)
        # Addressed replacement patches keep every counterexample reproducible
        # without copying the full 64,800-frame control vector for each case.
        for patch in patches:
            target = candidate
            parts = patch['path'].strip('/').split('/')
            for part in parts[:-1]:
                target = target[int(part)] if isinstance(target, list) else target[part]
            key = int(parts[-1]) if isinstance(target, list) else parts[-1]
            target[key] = patch['value']
        result = evaluate(candidate)
        failure = None
        try:
            assert result['qualification'] == 'NOT_RUN' and result['formalAdmission'] is False
            if expected:
                assert result['status'] == 'REJECTED'
                assert expected <= {row['code'] for row in result['issues']}, result['issues'][:5]
            else:
                assert result['status'] == 'READY_FOR_DOMAIN_REVIEW' and not result['issues']
                assert len(result['reductions']) == 486 and result['remaining']
        except AssertionError:
            failure = traceback.format_exc()
        record = {'id': identifier, 'status': 'FAIL' if failure else 'PASS',
                  'patches': patches, 'expectedIssueCodes': sorted(expected or []),
                  'result': result, 'failure': failure}
        (output / (identifier + '.json')).write_text(json.dumps(record, indent=2), encoding='utf-8')
        cases.append({'id': identifier, 'status': record['status'], 'error': failure,
                      'artifact': {'path': str(output / (identifier + '.json')),
                                   'sha256': sha(output / (identifier + '.json'))}})

    def change(identifier, path, value, code):
        run(identifier, [{'path': path, 'value': value}], {code})

    run('complete-control-remains-unqualified', [])
    change('missing-gpu', '/cells/0/frames/0/gpu', None, 'MISSING_GPU_FRAME_ASSOCIATION')
    change('gpu-associated-with-wrong-frame', '/cells/0/frames/0/gpu/presentId', 'other', 'MISSING_GPU_FRAME_ASSOCIATION')
    change('gpu-reversed-clock', '/cells/0/frames/0/gpu/endMs', -1, 'MISSING_GPU_FRAME_ASSOCIATION')
    change('missing-input', '/cells/0/inputs', [], 'MISSING_PHYSICAL_INPUT')
    change('synthetic-input-cannot-claim-physical', '/cells/0/inputs/0/origin', 'synthetic', 'INPUT_NOT_LINKED_TO_COMPOSED_FRAME')
    change('malformed-input-frame', '/cells/0/inputs/0/presentId', [], 'INPUT_NOT_LINKED_TO_COMPOSED_FRAME')
    change('slow-physical-input', '/cells/0/inputs/0/composedMs', 100.001, 'BUDGET_EXCEEDED')
    change('required-failure', '/failures', ['original-case-failure'], 'FAILED_OR_SKIPPED_REQUIRED_CASE')
    change('required-skip', '/requiredSkips', ['original-case-ignore'], 'FAILED_OR_SKIPPED_REQUIRED_CASE')
    change('smaller-content', '/fixture/gameplayObjects', 512, 'FIXTURE_CHANGED_OR_MISSING')
    change('adaptive-warmup', '/sampling/warmupFrames', 900, 'SAMPLING_CHANGED_OR_MISSING')
    change('lower-resolution', '/sampling/resolution', [640, 360], 'SAMPLING_CHANGED_OR_MISSING')
    change('relaxed-budget', '/budgets/metrics/3/activeValue', 30, 'BUDGETS_CHANGED_OR_MISSING')
    change('missing-raw-frames-average-only', '/cells/0/frames', [], 'MISSING_FRAME_SAMPLES')
    change('dropped-tick', '/cells/0/frames/0/tick', 602, 'DROPPED_OR_REORDERED_TICK')
    change('duplicate-present', '/cells/0/frames/1/presentId', '0', 'MISSING_OR_DUPLICATE_PRESENT')
    change('boolean-duration', '/cells/0/frames/0/frameMs', True, 'INVALID_RAW_DURATION')
    change('string-duration', '/cells/0/frames/0/frameMs', '1', 'INVALID_RAW_DURATION')
    change('null-duration', '/cells/0/frames/0/frameMs', None, 'INVALID_RAW_DURATION')
    change('missing-repetition', '/cells', profile['cells'][:-1], 'INCOMPLETE_HOST_PRESET_REPETITIONS')
    change('duplicate-repetition', '/cells/1/repetition', 1, 'DUPLICATE_CELL')
    # Mean 2.9ms is fast, but the P95 is 20ms. Do not pool with the other 17 cells.
    patches = [{'path': f'/cells/0/frames/{i}/frameMs', 'value': 20 if i < 360 else 1}
               for i in range(3600)]
    run('fast-average-does-not-hide-slow-tail', patches, {'BUDGET_EXCEEDED'})
    patches = [{'path': f'/cells/0/frames/{i}/simulationMs', 'value': 20}
               for i in range(37)]
    run('simulation-p99-remains-blocking', patches, {'BUDGET_EXCEEDED'})
    for name, values in profile['cells'][0]['series'].items():
        change('over-budget-' + name, '/cells/0/series/' + name, [values[0] + 1], 'BUDGET_EXCEEDED')
    change('over-budget-playerPeakRssMiB', '/cells/9/series/playerPeakRssMiB', [1025], 'BUDGET_EXCEEDED')
    change('missing-capacity-sample', '/cells/0/series/hostQueuedRequests', [], 'MISSING_OR_INVALID_RAW_SERIES')
    change('fractional-work-count', '/cells/0/series/stableModuleRecompiles', [0.5], 'INVALID_CAPACITY_OR_WORK_COUNT')
    change('invalid-cpu-denominator', '/cells/0/cpuBatches/0/ticks', 0, 'MISSING_OR_INVALID_CPU_BATCHES')
    change('overflowing-cpu-sum', '/cells/0/cpuBatches',
           [{'cpuMicros': 1e308, 'ticks': 1}, {'cpuMicros': 1e308, 'ticks': 1}], 'MISSING_OR_INVALID_CPU_BATCHES')
    paths = [Path(__file__), ROOT / 'scripts/engine/r18_qualification_preflight.py',
             ROOT / 'scripts/engine/r18_frame_tick_admission.py', CONTRACT, policy_path]
    bindings = {str(path.resolve()): sha(path) for path in paths}
    for path in paths:
        (output / path.name).write_bytes(path.read_bytes())
    failures = [case for case in cases if case['status'] != 'PASS']
    result = {'identity': 'r18-qualification-rejection-checks/1',
              'status': 'PASS_REJECTION_PREFLIGHT_SCOPE' if not failures else 'FAIL',
              'originalCase': original, 'dimensions': mapping['dimensions'],
              'cases': cases, 'failures': failures, 'skips': [], 'bindings': bindings,
              'controlInput': {'path': str(output / 'control-input.json'),
                               'sha256': sha(output / 'control-input.json'), 'kind': 'CONTROL'},
              'qualification': 'NOT_RUN', 'formalAdmission': False,
              'scope': 'Executable rejection boundary only. No measured device, memory or performance qualification.'}
    (output / 'result.json').write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps({'path': str(output / 'result.json'), 'status': result['status'],
                      'passed': len(cases) - len(failures), 'total': len(cases)}))
    return 1 if failures else 0


if __name__ == '__main__':
    raise SystemExit(main())
