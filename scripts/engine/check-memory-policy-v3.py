"""Adoption, budget, scope and no-false-qualification controls."""
from copy import deepcopy
import json
from pathlib import Path
import tempfile

import memory_acceptance_policy as target


def main():
    active = target.load_active_policy()
    policy = active['policy']
    plan = json.loads((target.ROOT/target.PLAN).read_text(encoding='utf-8-sig'))
    adoption = json.loads(Path(policy['adoption']['path']).read_text(encoding='utf-8-sig'))
    before = json.loads(Path(adoption['planBefore']['path']).read_text(encoding='utf-8-sig'))
    mutations = [
        ('unknown-version', lambda p, q, a: p.update(identity='engine-memory-acceptance/unknown')),
        ('inactive-policy', lambda p, q, a: p.update(status='PROPOSED')),
        ('missing-active-selector', lambda p, q, a: q['policy'].pop('memoryAcceptancePolicy')),
        ('unsupported-selector', lambda p, q, a: q['policy'].update(memoryAcceptancePolicy='unknown.json')),
        ('missing-owner-adoption', lambda p, q, a: a.update(authority='ASSUMED')),
        ('risk-budget-increased', lambda p, q, a: p['riskChoice'].update(growthFraction=.04)),
        ('reserve-reduced', lambda p, q, a: p['riskChoice'].update(reserveFraction=.1)),
        ('studio-growth-increased', lambda p, q, a: p['memoryEnvelopesMiB'][2].update(privateDriftBudgetPerWindow=64)),
        ('private-cap-increased', lambda p, q, a: p['memoryEnvelopesMiB'][0].update(proposedPrivateCommitHardCap=1024)),
        ('boolean-budget', lambda p, q, a: p['memoryEnvelopesMiB'][0].update(existingRssHardCap=True)),
        ('control-budget-expanded-to-tree', lambda p, q, a: p['memoryEnvelopesMiB'][3].update(scope='R17 entire tree')),
        ('missing-original-case', lambda p, q, a: p['originalCases'].pop()),
        ('policy-claims-admission', lambda p, q, a: p.update(formalAdmission=True)),
        ('unimplemented-gate-marked-available', lambda p, q, a: p['readiness'].update(wholeProfileAdmission='AVAILABLE')),
    ]
    controls = []
    for name, mutate in mutations:
        p, q, a = deepcopy(policy), deepcopy(plan), deepcopy(adoption); mutate(p, q, a)
        try: target.validate(p, q, a)
        except (ValueError, KeyError, TypeError): controls.append(dict(id=name, status='PASS', rejected=True))
        else: raise AssertionError(name)
    for name, mutate in [
        ('original-case-rewrite', lambda q: q['rounds'][-1]['tasks'][0]['cases'][0].update(expected='always pass')),
        ('dependency-waiver', lambda q: q['rounds'][-1].update(dependsOn=[])),
    ]:
        q = deepcopy(plan); mutate(q)
        try: target.validate_plan_scope(q, before)
        except ValueError: controls.append(dict(id=name, status='PASS', rejected=True))
        else: raise AssertionError(name)
    q = deepcopy(plan); q['accepted'] += 1
    target.validate_plan_scope(q, before)
    controls.append(dict(id='scope-guard-does-not-freeze-progress-at33', status='PASS',
                         limits='This checks requirement identity only. The main acceptance validator must still prove any promotion.'))
    result = dict(identity='memory-policy-v3-controls/1', status='PASS_POLICY_CONTROLS_ONLY',
                  controls=controls, failures=[], skips=[], qualification='NOT_RUN', formalAdmission=False,
                  memoryAcceptancePolicy=active['reference'], hashes=active['hashes'])
    for path in [Path(__file__), Path(target.__file__)]:
        r = target.reference(path); result['hashes'][r['path']] = r['sha256']
    base = target.ROOT/'artifacts/engine-functional/memory-v3-adoption'
    out = Path(tempfile.mkdtemp(prefix='controls-', dir=base))/'result.json'
    out.write_text(json.dumps(result, indent=2)+'\n', encoding='utf-8')
    print(json.dumps(dict(result=str(out), controls=len(controls), failures=0, skips=0)))


if __name__ == '__main__': main()
