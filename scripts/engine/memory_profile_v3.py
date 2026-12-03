"""Executable proposed R16 numeric envelope; never grants memory qualification.

Callers bind raw cycles, timeline peaks and the existing verified lifecycle report.
This module consumes their reviewed series, not a PASS label for the whole profile.
It intentionally is not registered in the active v2 admission dispatcher.
"""
import math
from statistics import median

MIB = 1048576
IDENTITY = 'memory-v3-numeric-result/1'
CASE_IDS = {'P86-02-C2'}


def require(condition, code):
    if not condition:
        raise ValueError(code)


def finite(value):
    return type(value) in (int, float) and math.isfinite(value)


def series_risk(series, window_units):
    points = series['samples']
    require(len(points) == 10 and series['completeTenPoints'] is True
            and series['missingCycles'] == [], 'INCOMPLETE_PROCESS_COHORT')
    xs = [p['cycle'] for p in points]
    ys = [p['valueMiB'] for p in points]
    require(all(type(x) is int for x in xs) and xs == sorted(set(xs)), 'INVALID_SAMPLE_ORDER')
    require(all(finite(y) and y >= 0 for y in ys), 'INVALID_SAMPLE_VALUE')
    slopes = [(ys[j] - ys[i]) / (xs[j] - xs[i])
              for i in range(len(xs)) for j in range(i + 1, len(xs))]
    delta, slope = median(ys[-3:]) - median(ys[:3]), median(slopes)
    require(finite(series['medianGrowthMiB']) and finite(series['slopeMiBPerReopen'])
            and series['medianGrowthMiB'] == delta and series['slopeMiBPerReopen'] == slope,
            'SUMMARY_RAW_DISAGREEMENT')
    return dict(endpointMiB=max(0, delta), slopeWindowMiB=max(0, slope * window_units),
                signedEndpointMiB=delta, signedSlopePerReopenMiB=slope)


def evaluate_r16(groups, lifecycle_comparisons, rss_peak_bytes, private_peak_bytes, profile):
    """Numeric subcheck only. Lifecycle proofs must already be hash-bound by caller."""
    result = dict(identity=IDENTITY, status='INCOMPLETE_EVIDENCE', failures=[], errors=[],
                  groups=[], alerts=[], qualification='NOT_RUN', formalAdmission=False,
                  policyActivated=False, scope='PROPOSED_R16_NUMERIC_SUBCHECK_ONLY')
    try:
        require(profile['scope'] == 'Studio owned viewport process tree', 'PROFILE_SCOPE')
        rss_cap = profile['existingRssHardCap']
        private_cap = profile['proposedPrivateCommitHardCap']
        ceiling = profile['qualificationPeakCeiling']
        budget = profile['privateDriftBudgetPerWindow']
        require(all(finite(n) and n > 0 for n in [rss_cap, private_cap, ceiling, budget]), 'INVALID_BUDGET')
        require(ceiling <= min(rss_cap, private_cap) and budget <= ceiling, 'INVALID_ENVELOPE')
        require(all(type(n) is int and n >= 0 for n in [rss_peak_bytes, private_peak_bytes]), 'INVALID_PEAK')
        require(len(groups) == 6 and all(type(g['dpi']) in (int, float) for g in groups)
                and {(g['dpi'], g['metric']) for g in groups} ==
                {(dpi, metric) for dpi in (1, 1.5, 2) for metric in ('rssBytes', 'privateBytes')},
                'DPI_METRIC_COVERAGE')
        used_proofs = set()
        cohort_sets = []
        for group in groups:
            dpi, metric = group['dpi'], group['metric']
            tree = series_risk(group['aggregate'], 30)
            xs = [p['cycle'] for p in group['aggregate']['samples']]
            offset = {1: 11, 1.5: 9, 2: 10}[dpi]
            require(xs == list(range(offset, 39, 3)), 'CHANGED_MEASUREMENT_SCHEDULE')
            owners, helpers, seen = [], [], set()
            for owner in group['processes']:
                key = (owner['pid'], owner['birth'])
                require(type(key[0]) is int and 0 < key[0] < 2**32
                        and isinstance(key[1], str) and key[1].isascii()
                        and key[1].isdecimal() and int(key[1]) > 0 and key not in seen,
                        'INVALID_OWNER_IDENTITY')
                seen.add(key)
                if owner['completeTenPoints']:
                    require([p['cycle'] for p in owner['samples']] == xs, 'OWNER_SAMPLE_SCHEDULE')
                    owners.append(dict(pid=key[0], birth=key[1], **series_risk(owner, 30)))
                else:
                    proofs = [(i, p) for i, p in enumerate(lifecycle_comparisons)
                              if p['dpi'] == dpi and p['metric'] == metric
                              and (p['retirement']['pid'], p['retirement']['birth']) == key]
                    require(len(proofs) == 1, 'UNPROVED_INCOMPLETE_COHORT')
                    i, proof = proofs[0]
                    require(proof['samples'] == owner['samples'] and proof['missingCycles'] == owner['missingCycles'],
                            'LIFECYCLE_SERIES_MISMATCH')
                    used_proofs.add(i)
                    helpers.append(proof['retirement'])
            require(owners, 'MISSING_PERSISTENT_OWNERS')
            cohort_sets.append({(p['pid'], p['birth']) for p in owners})
            # Include helper bytes in every aggregate point; never fill absent owners with zero trends.
            for point in group['aggregate']['samples']:
                total = sum(p['valueMiB'] for owner in group['processes'] for p in owner['samples']
                            if p['cycle'] == point['cycle'])
                require(total == point['valueMiB'], 'INCOHERENT_PROCESS_SUM')
            peak = (rss_peak_bytes if metric == 'rssBytes' else private_peak_bytes) / MIB
            require(peak >= max(p['valueMiB'] for p in group['aggregate']['samples']), 'PEAK_BELOW_BOUNDARY')
            indices = dict(treeEndpoint=tree['endpointMiB'], treeSlopeWindow=tree['slopeWindowMiB'],
                           positiveOwnerEndpoints=sum(p['endpointMiB'] for p in owners),
                           positiveOwnerSlopeWindows=sum(p['slopeWindowMiB'] for p in owners))
            exceeded = [k for k, v in indices.items() if v > budget] if metric == 'privateBytes' else []
            result['groups'].append(dict(dpi=dpi, metric=metric, indicesMiB=indices, exceeded=exceeded,
                                         owners=sorted(owners, key=lambda p: max(p['endpointMiB'], p['slopeWindowMiB']), reverse=True),
                                         finiteHelpers=helpers))
            if exceeded:
                result['failures'].append(dict(code='FAIL_PRIVATE_COMMIT_DRIFT', dpi=dpi, indices=exceeded))
            if metric == 'rssBytes' and tree['signedEndpointMiB'] > 32:
                result['alerts'].append(dict(code='R16_REOPEN_RSS_GROWTH_ALERT', dpi=dpi,
                                             observedMiB=tree['signedEndpointMiB'], thresholdMiB=32))
        require(all(s == cohort_sets[0] for s in cohort_sets), 'PERSISTENT_COHORT_CHANGED')
        require(used_proofs == set(range(len(lifecycle_comparisons))), 'UNUSED_LIFECYCLE_PROOF')
        for metric, peak, cap in [('rssBytes', rss_peak_bytes / MIB, rss_cap),
                                  ('privateBytes', private_peak_bytes / MIB, private_cap)]:
            code = 'FAIL_PEAK_BUDGET' if peak > cap else 'FAIL_CAPACITY_MARGIN' if peak > ceiling else None
            if code:
                result['failures'].append(dict(code=code, metric=metric, observedMiB=peak))
        result['peaksMiB'] = dict(rss=rss_peak_bytes / MIB, privateCommit=private_peak_bytes / MIB)
        result['budgetMiB'] = budget
        result['status'] = 'FAIL_PROPOSED_NUMERIC_ENVELOPE' if result['failures'] else 'WITHIN_PROPOSED_NUMERIC_ENVELOPE'
    except (ValueError, KeyError, TypeError, OverflowError) as error:
        result['errors'].append(str(error))
    return result


def attach_numeric_reference(case, reference, result):
    """Append an explicitly non-admitting result without altering original outcomes."""
    require(case['id'] in CASE_IDS and result['identity'] == IDENTITY
            and result['qualification'] == 'NOT_RUN' and result['formalAdmission'] is False
            and result['policyActivated'] is False, 'NUMERIC_ATTACHMENT_SCOPE')
    require(set(reference) == {'path', 'sha256'} and isinstance(reference['path'], str)
            and isinstance(reference['sha256'], str) and len(reference['sha256']) == 64
            and all(c in '0123456789abcdef' for c in reference['sha256']), 'INVALID_REFERENCE')
    case.setdefault('profileRefs', []).append(dict(**reference, identity=IDENTITY,
        status=result['status'], scope=result['scope'], qualification='NOT_RUN', formalAdmission=False))
