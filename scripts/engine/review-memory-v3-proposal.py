"""Offline proposal feasibility only; no policy activation or qualification."""
import hashlib
import json
import math
from fractions import Fraction
from pathlib import Path
import tempfile

import r16_bounded_trend_admission as original
import memory_profile_v3 as evaluator

ROOT = Path(__file__).resolve().parents[2]
PROPOSAL = ROOT / 'docs/design/ENGINE-MEMORY-ACCEPTANCE-v3-PROPOSAL.json'


def reference(path):
    path = Path(path).resolve()
    return dict(path=str(path), sha256=hashlib.sha256(path.read_bytes()).hexdigest())


def growth_risk(tree, owners, window_units, budget):
    for n in [window_units, budget, *[p[k] for p in [tree, *owners]
                                    for k in ['medianGrowthMiB', 'slopeMiBPerReopen']]]:
        original.require(type(n) in (int, float) and math.isfinite(n), 'INVALID_NUMBER')
    original.require(window_units > 0 and budget >= 0, 'INVALID_BUDGET')
    indices = dict(treeEndpoint=max(0, tree['medianGrowthMiB']),
                   treeSlopeWindow=max(0, tree['slopeMiBPerReopen'] * window_units),
                   positiveOwnerEndpoints=sum(max(0, p['medianGrowthMiB']) for p in owners),
                   positiveOwnerSlopeWindows=sum(max(0, p['slopeMiBPerReopen'] * window_units) for p in owners))
    return dict(indicesMiB=indices, budgetMiB=budget,
                exceeded=[k for k, v in indices.items() if v > budget],
                interpretation='Growth-risk indices, not physical peak sums or confidence limits.')


def controls():
    def row(delta, slope): return dict(medianGrowthMiB=delta, slopeMiBPerReopen=slope)
    flat = row(0, 0)
    checks = []
    def check(name, condition):
        original.require(condition, name); checks.append(dict(id=name, status='PASS'))
    check('flat-numeric-subcheck', not growth_risk(flat, [flat], 30, 30.72)['exceeded'])
    check('endpoint-growth-rejected', 'treeEndpoint' in growth_risk(row(31, 0), [], 30, 30.72)['exceeded'])
    check('slope-growth-rejected', 'treeSlopeWindow' in growth_risk(row(0, 2), [], 30, 30.72)['exceeded'])
    check('owner-shrinkage-cannot-cancel-growth', growth_risk(flat, [row(40, 2), row(-40, -2)], 30, 30.72)['exceeded'] ==
          ['positiveOwnerEndpoints', 'positiveOwnerSlopeWindows'])
    check('budget-equality-allowed', not growth_risk(row(30.72, 0), [row(30.72, 0)], 30, 30.72)['exceeded'])
    check('negative-growth-not-a-leak-proof', not growth_risk(row(-10, -1), [row(-10, -1)], 30, 30.72)['exceeded'])
    for value in [True, float('nan'), float('inf')]:
        try: growth_risk(row(value, 0), [], 30, 30.72)
        except ValueError: pass
        else: raise ValueError('INVALID_NUMBER_ACCEPTED')
    check('invalid-numbers-rejected', True)
    check('fixed-risk-budget-arithmetic', Fraction(1536) * Fraction(1, 5) / 10 == Fraction('30.72'))
    return checks


def main():
    reader = original.Reader()
    proposal = reader.bind(reference(PROPOSAL))
    original.require(proposal['status'] == 'PROPOSED_NOT_ACTIVE', 'PROPOSAL_SCOPE')
    evidence = proposal['basis']['localEvidence']
    matrix_path = ROOT / evidence['matrix']
    matrix = reader.bind(reference(matrix_path))
    old_review = reader.bind(reference(ROOT / evidence['referenceRecord']))
    lifecycle = reader.bind(reference(ROOT / evidence['lifecycleReview']))
    original.require(old_review['references']['matrix'] == reference(matrix_path), 'MATRIX_BINDING')
    original.require(lifecycle['matrix'] == reference(matrix_path), 'LIFECYCLE_MATRIX_BINDING')
    original.require(lifecycle['status'] == 'PASS_LIFECYCLE_METHOD_ONLY', 'LIFECYCLE_REVIEW')
    for path, sha in lifecycle['hashes'].items():
        reader.bind(dict(path=path, sha256=sha), parse=False)
    for p in [Path(__file__), Path(evaluator.__file__), Path(original.__file__), Path(original.reference.__file__)]:
        reader.bind(reference(p), parse=False)
    profiles = proposal['memoryEnvelopesMiB']
    profile = next(p for p in profiles if p['scope'] == 'Studio owned viewport process tree')
    budget = profile['privateDriftBudgetPerWindow']
    original.require(budget == profile['existingRssHardCap'] * proposal['basis']['productRiskChoice']['growthFraction'], 'BUDGET_FORMULA')
    active = [w for w in matrix['windows'] if w['arm'] == 'active']
    original.require([w['repetition'] for w in active] == [1, 2, 3], 'REPETITION_COVERAGE')
    windows = []
    for arm in active:
        directory = Path(arm['directory'])
        def raw(path):
            ref = reference(path)
            original.require(matrix['artifactHashes'].get(str(path)) == ref['sha256'], 'RAW_MATRIX_BINDING')
            return reader.bind(ref)
        cycles = raw(directory / 'cycles.json')
        final = raw(directory / 'timeline/final.json')
        groups = original.reference.review_cycles(cycles)['groups']
        prior = next(w for w in lifecycle['windows'] if w['repetition'] == arm['repetition'] and w['arm'] == 'active')
        compared = []
        for group in groups:
            if group['metric'] != 'privateBytes': continue
            persistent = []
            retired = []
            for owner in group['processes']:
                if owner['completeTenPoints']:
                    persistent.append(owner)
                    continue
                proofs = [p for p in prior['lifecycleComparisons'] if p['dpi'] == group['dpi'] and p['metric'] == group['metric']
                          and (p['retirement']['pid'], p['retirement']['birth']) == (owner['pid'], owner['birth'])]
                original.require(len(proofs) == 1 and proofs[0]['samples'] == owner['samples']
                                 and proofs[0]['missingCycles'] == owner['missingCycles'], 'UNPROVED_INCOMPLETE_COHORT')
                retired.append(proofs[0]['retirement'])
            compared.append(dict(dpi=group['dpi'], **growth_risk(group['aggregate'], persistent, 30, budget),
                                 classifiedFiniteHelpers=retired))
        rss_peak = final['sampledTreeRssPeak']['bytes'] / 1048576
        private_peak = final['sampledTreePrivateCommitPeak']['bytes'] / 1048576
        numeric = evaluator.evaluate_r16(groups, prior['lifecycleComparisons'],
            final['sampledTreeRssPeak']['bytes'], final['sampledTreePrivateCommitPeak']['bytes'], profile)
        original.require(not numeric['errors'], 'NUMERIC_EVALUATOR_COVERAGE:' + str(numeric['errors']))
        for group in compared:
            checked = next(g for g in numeric['groups'] if g['dpi'] == group['dpi'] and g['metric'] == 'privateBytes')
            original.require(checked['indicesMiB'] == group['indicesMiB'] and checked['exceeded'] == group['exceeded'],
                             'INDEPENDENT_FORMULA_DISAGREEMENT')
        windows.append(dict(repetition=arm['repetition'], rssPeakMiB=rss_peak, privateCommitPeakMiB=private_peak,
                            belowProposedPeakCeiling=max(rss_peak, private_peak) <= profile['qualificationPeakCeiling'],
                            groups=compared, numericEnvelope=numeric,
                            failsProposedDriftGuard=any(g['exceeded'] for g in compared)))
    original.require(reader.stable(), 'INPUT_CHANGED')
    result = dict(identity='memory-v3-proposal-offline-feasibility/1', status='PROPOSAL_TRIAL_ONLY',
                  numericControls=controls(), windows=windows, proposal=reference(PROPOSAL), hashes=reader.hashes,
                  conclusion='All3active references fail the proposed private-commit risk guard; peaks fit the proposed reserve. This is a concrete numeric rejection under a proposal, not a leak diagnosis, active-policy result or qualification. No thresholds were fitted to make these data pass.',
                  newWorkloadRuns=0, policyActivated=False, qualification='NOT_RUN', formalAdmission=False)
    original.require(all(w['failsProposedDriftGuard'] for w in windows), 'DOCUMENTED_TRIAL_CONCLUSION_CHANGED')
    base = ROOT / 'artifacts/engine-functional/memory-v3-proposal'; base.mkdir(exist_ok=True)
    target = Path(tempfile.mkdtemp(prefix='trial-', dir=base)) / 'result.json'
    target.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps(dict(result=str(target), controls=len(result['numericControls']),
                         failedReferenceArms=sum(w['failsProposedDriftGuard'] for w in windows),
                         maximumRiskIndicesMiB=[max(v for g in w['groups'] for v in g['indicesMiB'].values()) for w in windows],
                         budgetMiB=budget, newWorkloadRuns=0, formalAdmission=False)))


if __name__ == '__main__': main()
