"""Failure-oriented controls for the inactive memory proposal numeric evaluator."""
from copy import deepcopy
import hashlib
import json
from pathlib import Path
import tempfile

import memory_profile_v3 as target
import r16_bounded_trend_admission as original

ROOT = Path(__file__).resolve().parents[2]
MIB = 1048576
PROFILE = dict(scope='Studio owned viewport process tree', existingRssHardCap=1536,
               proposedPrivateCommitHardCap=1536, qualificationPeakCeiling=1228.8,
               privateDriftBudgetPerWindow=30.72)


def fixture(private_steps=(0, 0), rss_steps=(0, 0)):
    groups = []
    for dpi, offset in [(1, 11), (1.5, 9), (2, 10)]:
        rows = [dict(cycle=x) for x in range(offset, 39, 3)]
        for metric, steps in [('privateBytes', private_steps), ('rssBytes', rss_steps)]:
            values = [[int((200 + i * step) * MIB) for i in range(10)] for step in steps]
            owners = [dict(pid=i + 1, birth=str(i + 100), **original.reference.series(rows, v))
                      for i, v in enumerate(values)]
            groups.append(dict(dpi=dpi, metric=metric, processes=owners,
                               aggregate=original.reference.series(rows, [sum(v[i] for v in values) for i in range(10)])))
    return groups


def main():
    checks = []
    def check(name, condition):
        if not condition:
            raise AssertionError(name)
        checks.append(dict(id=name, status='PASS'))
    def run(groups=None, **kw):
        args = dict(groups=fixture() if groups is None else groups, lifecycle_comparisons=[],
                    rss_peak_bytes=800*MIB, private_peak_bytes=800*MIB, profile=deepcopy(PROFILE))
        args.update(kw)
        return target.evaluate_r16(**args)
    def codes(result):
        return {f['code'] for f in result['failures']}
    def incomplete(name, groups):
        check(name, run(groups)['status'] == 'INCOMPLETE_EVIDENCE')

    flat = run()
    check('flat-only-numeric-pass', flat['status'] == 'WITHIN_PROPOSED_NUMERIC_ENVELOPE'
          and flat['qualification'] == 'NOT_RUN' and flat['formalAdmission'] is False)
    check('real-persistent-growth', 'FAIL_PRIVATE_COMMIT_DRIFT' in codes(run(fixture((4, 0)))))
    cancel = run(fixture((4, -4)))
    check('shrinkage-cannot-hide-owner-growth', all(g['indicesMiB']['treeEndpoint'] == 0
          and 'positiveOwnerSlopeWindows' in g['exceeded'] for g in cancel['groups'] if g['metric'] == 'privateBytes'))
    rss = run(fixture(rss_steps=(6, 0)))
    check('rss-growth-alert-only', rss['status'] == 'WITHIN_PROPOSED_NUMERIC_ENVELOPE' and len(rss['alerts']) == 3)
    check('rss-hard-cap', 'FAIL_PEAK_BUDGET' in codes(run(rss_peak_bytes=1536*MIB+1)))
    check('private-hard-cap', 'FAIL_PEAK_BUDGET' in codes(run(private_peak_bytes=1536*MIB+1)))
    check('reserve-is-required', 'FAIL_CAPACITY_MARGIN' in codes(run(private_peak_bytes=1300*MIB)))
    check('hard-cap-equality-still-needs-reserve', codes(run(rss_peak_bytes=1536*MIB)) == {'FAIL_CAPACITY_MARGIN'})
    p = deepcopy(PROFILE); p['qualificationPeakCeiling'] = 800
    check('ceiling-equality', run(profile=p)['status'] == 'WITHIN_PROPOSED_NUMERIC_ENVELOPE')
    p['privateDriftBudgetPerWindow'] = 30
    check('drift-budget-equality', run(fixture((3, 0)), profile=p)['status'] == 'WITHIN_PROPOSED_NUMERIC_ENVELOPE')
    p['privateDriftBudgetPerWindow'] = 29.999
    check('drift-just-over-budget', 'FAIL_PRIVATE_COMMIT_DRIFT' in codes(run(fixture((3, 0)), profile=p)))
    incomplete('missing-dpi', fixture()[:-2])
    g = fixture(); g[-1] = deepcopy(g[0]); incomplete('duplicate-group', g)
    g = fixture(); g[0]['processes'].pop(); incomplete('omitted-owner', g)
    g = fixture(); g[0]['processes'][0]['birth'] = '999'; incomplete('replaced-persistent-birth', g)
    g = fixture(); g[0]['processes'][0]['pid'] = True; incomplete('boolean-pid', g)
    g = fixture(); g[0]['dpi'] = True; incomplete('boolean-dpi', g)
    g = fixture(); g[0]['aggregate']['medianGrowthMiB'] = False; incomplete('boolean-summary', g)
    g = fixture(); g[0]['processes'].append(deepcopy(g[0]['processes'][0])); incomplete('duplicate-owner', g)
    g = fixture(); g[0]['aggregate']['medianGrowthMiB'] = 0.1; incomplete('forged-summary', g)
    g = fixture(); g[0]['processes'][0]['samples'][0]['valueMiB'] = float('nan'); incomplete('nan-sample', g)
    g = fixture(); g[0]['processes'][0]['samples'][0]['cycle'] += 1; incomplete('changed-cycle', g)
    g = fixture(); g[0]['processes'][0]['completeTenPoints'] = False; incomplete('unproved-finite-helper', g)
    check('peak-cannot-omit-boundary', run(rss_peak_bytes=1)['status'] == 'INCOMPLETE_EVIDENCE')
    check('missing-peak-not-zero', run(private_peak_bytes=None)['status'] == 'INCOMPLETE_EVIDENCE')
    check('boolean-peak', run(private_peak_bytes=True)['status'] == 'INCOMPLETE_EVIDENCE')
    # The caller supplies a previously verified lifecycle proof. Its finite helper
    # still contributes to coherent tree samples and therefore peak checks.
    g = fixture(); group = g[1]; rows = [dict(cycle=p['cycle']) for p in group['aggregate']['samples']]
    values = [None] * 10; values[4] = 500*MIB
    helper = dict(pid=99, birth='999', **original.reference.series(rows, values))
    group['processes'].append(helper)
    group['aggregate'] = original.reference.series(rows, [400*MIB+(v or 0) for v in values])
    proof = dict(dpi=group['dpi'], metric=group['metric'], retirement=dict(pid=99, birth='999'),
                 samples=helper['samples'], missingCycles=helper['missingCycles'])
    good_helper = run(g, lifecycle_comparisons=[proof], rss_peak_bytes=900*MIB)
    check('finite-helper-numeric-series-retained', good_helper['status'] == 'WITHIN_PROPOSED_NUMERIC_ENVELOPE'
          and len(good_helper['groups'][1]['finiteHelpers']) == 1)
    check('helper-peak-cannot-be-omitted', run(g, lifecycle_comparisons=[proof])['status'] == 'INCOMPLETE_EVIDENCE')
    bad = deepcopy(proof); bad['samples'][0]['valueMiB'] -= 1
    check('helper-proof-mismatch', run(g, lifecycle_comparisons=[bad], rss_peak_bytes=900*MIB)['status'] == 'INCOMPLETE_EVIDENCE')
    check('unused-helper-proof', run(lifecycle_comparisons=[proof])['status'] == 'INCOMPLETE_EVIDENCE')
    for v in [True, float('nan'), float('inf'), -1, 0]:
        p = deepcopy(PROFILE); p['privateDriftBudgetPerWindow'] = v
        check('invalid-budget-' + str(v), run(profile=p)['status'] == 'INCOMPLETE_EVIDENCE')
    # Even a flat numeric result cannot erase a tiny actual resource leak or skipped assertion.
    for case_id in sorted(target.CASE_IDS):
        case = dict(id=case_id, status='FAIL', failures=[dict(bytes=1, code='RETIRED_OWNER')], skips=['DEVICE'])
        old = deepcopy(case)
        target.attach_numeric_reference(case, dict(path='result.json', sha256='0'*64), flat)
        check('preserve-original-' + case_id, {k: case[k] for k in old} == old
              and case['profileRefs'][0]['formalAdmission'] is False)
    for unsupported in ['P90-02-C4', 'P89-02-C2', 'P91-01-C3', 'P91-02-C3']:
        try:
            target.attach_numeric_reference(dict(id=unsupported), dict(path='result.json', sha256='0'*64), flat)
        except ValueError:
            check('reject-unimplemented-adapter-' + unsupported, True)
        else:
            raise AssertionError('unsupported-case-admitted')
    with tempfile.TemporaryDirectory(prefix='memory-v3-binding-') as temporary:
        p = Path(temporary) / 'source.json'; p.write_text('{}', encoding='utf-8')
        reader = original.Reader()
        reference = dict(path=str(p), sha256=hashlib.sha256(p.read_bytes()).hexdigest())
        reader.bind(reference); p.write_text('{"changed":true}', encoding='utf-8')
        check('source-drift-after-binding-rejected', not reader.stable())
        try:
            reader.bind(reference)
        except ValueError:
            check('source-hash-mismatch-rejected', True)
        else:
            raise AssertionError('changed-source-accepted')
    paths = [Path(__file__), Path(target.__file__), Path(original.reference.__file__)]
    result = dict(identity='memory-v3-numeric-controls/1', status='PASS_NUMERIC_CONTROLS_ONLY',
                  checks=checks, failed=0, skipped=0, newWorkloadRuns=0, qualification='NOT_RUN', formalAdmission=False,
                  hashes={str(p): hashlib.sha256(p.read_bytes()).hexdigest() for p in paths})
    base = ROOT / 'artifacts/engine-functional/memory-v3-proposal'
    base.mkdir(parents=True, exist_ok=True)
    out = Path(tempfile.mkdtemp(prefix='controls-', dir=base)) / 'result.json'
    out.write_text(json.dumps(result, indent=2) + '\n', encoding='utf-8')
    print(json.dumps(dict(result=str(out), checks=len(checks), failed=0, skipped=0)))


if __name__ == '__main__':
    main()
