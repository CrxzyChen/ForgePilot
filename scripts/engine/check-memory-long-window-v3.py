"""Controls for the prospective60minute memory evaluator; no workload launched."""
from copy import deepcopy
import hashlib
import json
from pathlib import Path
import tempfile

import memory_long_window_v3 as target

ROOT = Path(__file__).resolve().parents[2]
MIB = 1048576
PROFILE = dict(scope='Player', existingRssHardCap=1024, proposedPrivateCommitHardCap=1024,
               qualificationPeakCeiling=819.2, privateDriftBudgetPerWindow=20.48)
MANIFEST = dict(identity='memory-long-window-numeric-input/1', host='Player', durationMs=3600000,
                periodMs=100, observedDurationMs=3600000, minuteStrata=['steady']*60,
                requiredStrata=['steady'], persistentOwners=[dict(pid=1, birth='101'), dict(pid=2, birth='102')])


def samples(slopes=(0, 0), rss_slopes=(0, 0), schedule=None):
    rows = []
    for slot in range(36000):
        minute = slot // 600
        owners = [dict(pid=i+1, birth=str(101+i), privateBytes=int((100+minute*s)*MIB),
                       rssBytes=int((100+minute*rss_slopes[i])*MIB)) for i, s in enumerate(slopes)]
        rows.append(dict(slot=slot, elapsedMs=slot*100+10, stratum=(schedule or MANIFEST['minuteStrata'])[minute],
                         tree=dict(processes=owners, **{m: sum(o[m] for o in owners) for m in target.METRICS})))
    return rows


def main():
    checks = []; flat = samples()
    def check(name, condition):
        if not condition:
            raise AssertionError(name)
        checks.append(dict(id=name, status='PASS'))
    def run(rows=flat, manifest=MANIFEST, profile=PROFILE):
        return target.evaluate(manifest, rows, profile)
    def bad(name, edit, manifest=False):
        value = deepcopy(MANIFEST if manifest else flat); edit(value)
        result = run(manifest=value) if manifest else run(value)
        check(name, result['status'] == 'INCOMPLETE_EVIDENCE')
    def codes(result): return {f['code'] for f in result['failures']}
    within = run()
    check('complete60minute-numeric-only', within['status'] == 'WITHIN_PROPOSED_NUMERIC_ENVELOPE'
          and within['numericSlots'] == 36000 and within['minuteBins'] == 60 and within['qualification'] == 'NOT_RUN')
    growth = run(samples((1, 0)))
    check('actual-minute-slope-times60', growth['strata'][0]['indicesMiB']['treeSlopeWindow'] == 60
          and 'FAIL_PRIVATE_COMMIT_DRIFT' in codes(growth))
    cancellation = run(samples((1, -1)))
    check('owner-growth-not-cancelled', cancellation['strata'][0]['indicesMiB']['treeEndpoint'] == 0
          and cancellation['strata'][0]['indicesMiB']['positiveOwnerSlopeWindows'] == 60
          and 'FAIL_PRIVATE_COMMIT_DRIFT' in codes(cancellation))
    check('rss-drift-not-private-failure', run(samples(rss_slopes=(1, 0)))['status'] == 'WITHIN_PROPOSED_NUMERIC_ENVELOPE')
    p = deepcopy(PROFILE); p['privateDriftBudgetPerWindow'] = 60
    check('budget-equality', run(samples((1, 0)), profile=p)['status'] == 'WITHIN_PROPOSED_NUMERIC_ENVELOPE')
    p['privateDriftBudgetPerWindow'] = 59.999
    check('above-budget', 'FAIL_PRIVATE_COMMIT_DRIFT' in codes(run(samples((1, 0)), profile=p)))
    # This transient exists in an excluded transition minute; its peak must remain.
    m = deepcopy(MANIFEST); m['minuteStrata'][20] = None
    rows = samples(schedule=m['minuteStrata'])
    peak = rows[20*600]['tree']; peak['processes'].append(dict(pid=99, birth='199', rssBytes=900*MIB, privateBytes=900*MIB))
    for metric in target.METRICS: peak[metric] += 900*MIB
    result = run(rows, manifest=m)
    check('transition-finite-owner-peak-retained', codes(result) == {'FAIL_PEAK_BUDGET'}
          and result['nonpersistentOwners'] == [dict(pid=99, birth='199')])
    rows = deepcopy(flat); peak = rows[120]['tree']
    for metric in target.METRICS: peak['processes'][0][metric] = 750*MIB; peak[metric] = 850*MIB
    check('reserve-fails-below-hard-cap', codes(run(rows)) == {'FAIL_CAPACITY_MARGIN'})
    # Alternate comparable phases use real minute timestamps, not compressed indices.
    m = deepcopy(MANIFEST); m['minuteStrata'] = ['a' if i % 2 else 'b' for i in range(60)]; m['requiredStrata'] = ['a', 'b']
    result = run(samples((1, 0), schedule=m['minuteStrata']), manifest=m)
    check('noncontiguous-phase-time-axis', all(s['indicesMiB']['treeSlopeWindow'] == 60 for s in result['strata']))
    bad('missing-slot', lambda r: r.pop(100))
    bad('duplicate-slot', lambda r: r[100].update(slot=99))
    bad('late-slot', lambda r: r[100].update(elapsedMs=10100))
    bad('boolean-time', lambda r: r[0].update(elapsedMs=True))
    bad('phase-mixing', lambda r: r[100].update(stratum='other'))
    bad('missing-owner', lambda r: r[100]['tree']['processes'].pop())
    bad('replacement-owner', lambda r: r[100]['tree']['processes'][0].update(birth='999'))
    bad('duplicate-owner', lambda r: r[100]['tree']['processes'].append(deepcopy(r[100]['tree']['processes'][0])))
    bad('float-birth-is-not-native-identity', lambda r: r[100]['tree']['processes'][0].update(birth=101.0))
    bad('incoherent-tree', lambda r: r[100]['tree'].update(privateBytes=0))
    bad('nan-counter', lambda r: r[100]['tree']['processes'][0].update(privateBytes=float('nan')))
    bad('negative-counter', lambda r: r[100]['tree']['processes'][0].update(privateBytes=-1))
    bad('boolean-counter', lambda r: r[100]['tree']['processes'][0].update(privateBytes=True))
    bad('short-duration', lambda m: m.update(observedDurationMs=3599999), True)
    bad('legacy30second-cadence-not100ms', lambda m: m.update(periodMs=30000), True)
    bad('missing-declared-phase', lambda m: m.update(requiredStrata=['steady', 'absent']), True)
    bad('duplicate-persistent-owner', lambda m: m['persistentOwners'].append(dict(pid=1, birth='101')), True)
    m = deepcopy(MANIFEST); m['minuteStrata'] = ['steady']*6 + [None]*54
    check('short-phase-not60minute-stability', run(samples(schedule=m['minuteStrata']), manifest=m)['status'] == 'INCOMPLETE_EVIDENCE')
    rows = samples(schedule=m['minuteStrata']); peak = rows[20000]['tree']
    peak['processes'][0]['privateBytes'] = 1100*MIB; peak['privateBytes'] = 1200*MIB
    result = run(rows, manifest=m)
    check('incomplete-phase-retains-observed-peak-failure', result['status'] == 'INCOMPLETE_EVIDENCE'
          and 'FAIL_PEAK_BUDGET' in codes(result))
    m['minuteStrata'] = ['steady' if i in (0, 10, 20, 30, 40) else None for i in range(60)]
    check('insufficient-comparable-bins', run(samples(schedule=m['minuteStrata']), manifest=m)['status'] == 'INCOMPLETE_EVIDENCE')
    for case_id in ['P91-01-C3', 'P91-02-C3']:
        case = dict(id=case_id, status='FAIL', failures=['RESOURCE_RETIRED_OWNER'], skips=['GPU'])
        saved = deepcopy(case); target.attach(case, dict(path='result.json', sha256='0'*64), within)
        check('preserve-original-' + case_id, all(case[k] == v for k, v in saved.items()))
    try: target.attach(dict(id='P90-02-C4'), dict(path='result.json', sha256='0'*64), within)
    except ValueError: check('no-method-case-promotion', True)
    else: raise AssertionError('method-case-promoted')
    sources = [Path(__file__), Path(target.__file__), ROOT/'scripts/engine/memory_profile_v3.py',
               ROOT/'docs/testing/MEMORY-v3-LONG-WINDOW-SUBCHECK.json']
    result = dict(identity='memory-long-window-controls/1', status='PASS_NUMERIC_CONTROLS_ONLY', checks=checks,
                  failed=0, skipped=0, newWorkloadRuns=0, qualification='NOT_RUN', formalAdmission=False,
                  hashes={str(p): hashlib.sha256(p.read_bytes()).hexdigest() for p in sources})
    base = ROOT/'artifacts/engine-functional/memory-v3-proposal'; base.mkdir(parents=True, exist_ok=True)
    out = Path(tempfile.mkdtemp(prefix='long-controls-', dir=base))/'result.json'
    out.write_text(json.dumps(result, indent=2)+'\n', encoding='utf-8')
    print(json.dumps(dict(result=str(out), passed=len(checks), failed=0, skipped=0)))


if __name__ == '__main__': main()
