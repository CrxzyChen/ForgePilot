"""Exercise v2 evidence admission and budget semantics with isolated corruption controls."""

import copy
import importlib.util
import json
from pathlib import Path
import tempfile


ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location('r16_v2', ROOT / 'scripts/engine/check-r16-acceptance-v2.py')
adapter = importlib.util.module_from_spec(spec)
spec.loader.exec_module(adapter)
policy = adapter.read(ROOT / adapter.POLICY)
metrics = {m['id']: m for m in policy['metrics']}
results = []


def case(identifier, fn):
    fn()
    results.append(dict(id=identifier, status='PASS'))


def rejects(fn):
    try:
        fn()
    except ValueError:
        return
    raise AssertionError('corruption admitted')


def observation(metric, value):
    return dict(metric=metric, value=value, budget=metrics['R16.' + metric]['legacyValue'],
                recordedBudgetStatus='FAIL', receipt='isolated-control', label='isolated-control')


def numeric(metric, value, expected, blocking):
    result = adapter.numeric_observation(observation(metric, value), metrics)
    assert result['numericVerdict'] == expected and result['blockingExceeded'] == blocking
    assert result['recordedBudgetStatus'] == 'FAIL' and result['qualification'] == 'NOT_RUN'


case('rss-alert-preserves-old-failure', lambda: numeric('postCycleRssGrowthMiB', 94.55, 'ALERT', False))
case('below-alert-not-a-memory-pass', lambda: numeric('warmRssGrowthMiB', 0, 'BELOW_ALERT', False))
case('rss-decrease-valid-observation', lambda: numeric('warmRssGrowthMiB', -10, 'BELOW_ALERT', False))
case('gpu-allocation-not-end-to-end-failure', lambda: numeric('gpuMainPassP95Ms', 9, 'ALLOCATION_EXCEEDED', False))
case('peak-budget-still-blocks', lambda: numeric('playerPeakRssMiB', 1025, 'FAIL', True))
case('end-to-end-budget-still-blocks', lambda: numeric('frameProcessingP95Ms', 17, 'FAIL', True))
case('numeric-boundary-not-qualification', lambda: numeric('frameProcessingP95Ms', 16.7, 'WITHIN_RECORDED_LIMIT', False))
for name, value in [('null', None), ('boolean', True), ('nan', float('nan')), ('infinity', float('inf'))]:
    case('reject-' + name, lambda value=value: rejects(lambda: adapter.numeric_observation(
        observation('frameProcessingP95Ms', value), metrics)))
case('negative-time-rejected', lambda: rejects(lambda: adapter.numeric_observation(
    observation('frameProcessingP95Ms', -1), metrics)))
bad = observation('frameProcessingP95Ms', 20)
bad['budget'] = 30
case('changed-recorded-budget-rejected', lambda: rejects(lambda: adapter.numeric_observation(bad, metrics)))
unknown = observation('frameProcessingP95Ms', 10)
unknown['metric'] = 'invented'
case('unknown-metric-rejected', lambda: rejects(lambda: adapter.numeric_observation(unknown, metrics)))

legacy = dict(cases=[dict(id='P85-02-C' + str(i), status='FAIL' if i == 3 else 'PASS') for i in range(1, 5)])


def layered_stale():
    result = adapter.layer_cases('P85-02', legacy, policy, False)
    assert result[0]['dimensions']['functional'] == 'NOT_RUN'
    assert result[0]['originalStatus'] == 'PASS'
    assert result[2]['dimensions']['functional'] == 'DEFERRED_NOT_RUN'
    assert result[2]['originalStatus'] == 'FAIL'


def layered_exact():
    result = adapter.layer_cases('P85-02', legacy, policy, True)
    assert result[0]['dimensions']['functional'] == 'PASS'
    assert result[1]['dimensions']['capacity'] == 'NOT_RUN'
    assert result[3]['dimensions']['work'] == 'PASS'
    assert result[3]['dimensions']['performance'] == 'NOT_RUN'
    assert not any(row['profileRefs'] for row in result)


case('stale-functional-pass-not-readmitted', layered_stale)
case('exact-functional-support-does-not-grant-profile', layered_exact)
missing = copy.deepcopy(legacy)
missing['cases'].pop()
case('missing-original-case-rejected', lambda: rejects(lambda: adapter.layer_cases('P85-02', missing, policy, True)))
reordered = copy.deepcopy(legacy)
reordered['cases'].reverse()
case('changed-case-identity-order-rejected', lambda: rejects(lambda: adapter.layer_cases('P85-02', reordered, policy, True)))

with tempfile.TemporaryDirectory(prefix='r16-v2-controls-') as folder:
    base = Path(folder)
    source, artifact = base / 'source.ts', base / 'raw.json'
    source.write_text('original source', encoding='utf-8')
    artifact.write_text('{}', encoding='utf-8')
    receipt = dict(hashes={str(source): adapter.sha(source)}, artifactHashes={str(artifact): adapter.sha(artifact)})

    def exact_bindings():
        bindings = adapter.Bindings()
        result = bindings.inspect(receipt)
        assert result['status'] == 'MATCH' and result['counts'] == dict(source=1, artifact=1)
        assert bindings.changed_during_run() == []

    case('actual-source-and-raw-bytes-match', exact_bindings)
    bindings = adapter.Bindings()
    bindings.inspect(receipt)
    source.write_text('changed source, preserved raw', encoding='utf-8')
    case('source-change-during-audit-detected', lambda: adapter.require(
        bindings.changed_during_run() == [str(source.resolve())], 'missed source race'))
    case('stale-source-binding-detected', lambda: adapter.require(
        adapter.Bindings().inspect(receipt)['status'] == 'STALE', 'stale source admitted'))
    source.write_text('original source', encoding='utf-8')
    artifact.write_text('{"changed":true}', encoding='utf-8')
    case('raw-artifact-change-detected', lambda: adapter.require(
        adapter.Bindings().inspect(receipt)['changes'][0]['group'] == 'artifact', 'raw change admitted'))
    artifact.unlink()
    case('missing-raw-artifact-detected', lambda: adapter.require(
        adapter.Bindings().inspect(receipt)['changes'][0]['disposition'] == 'MISSING', 'missing raw admitted'))
    case('empty-source-map-rejected', lambda: rejects(lambda: adapter.Bindings().inspect(dict(hashes={}))))
    case('malformed-digest-rejected', lambda: rejects(lambda: adapter.Bindings().inspect(
        dict(hashes={str(source): 'X' * 64}))))

output = dict(identity='r16-acceptance-v2-controls/1', status='PASS', cases=results, failures=[], skips=[],
              qualification='NOT_RUN', formalAdmission=False,
              scope='ISOLATED_EVIDENCE_CORRUPTION_AND_BUDGET_SEMANTICS_NOT_ENGINE_QUALIFICATION',
              hashes={p: adapter.sha(ROOT / p) for p in [adapter.CONTRACT, adapter.POLICY,
                      'scripts/engine/check-r16-acceptance-v2.py', 'scripts/engine/check-r16-acceptance-v2-controls.py']})
base = ROOT / 'artifacts/engine-functional/r16-acceptance-v2'
base.mkdir(parents=True, exist_ok=True)
target = Path(tempfile.mkdtemp(prefix='controls-', dir=base)) / 'result.json'
target.write_text(json.dumps(output, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
print(json.dumps(dict(receipt=target.relative_to(ROOT).as_posix(), status='PASS', cases=len(results))))
