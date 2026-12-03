"""Proposed raw sixty-minute numeric evaluator, not a qualification gate."""
from statistics import median

from memory_profile_v3 import MIB, finite, require

IDENTITY = 'memory-long-window-numeric-result/1'
SCOPES = {'Studio': 'Studio owned viewport process tree', 'Player': 'Player'}
METRICS = ('rssBytes', 'privateBytes')


def owner_id(owner):
    pid, birth = owner['pid'], owner['birth']
    require(type(pid) is int and 0 < pid < 2**32 and isinstance(birth, str)
            and birth.isascii() and birth.isdecimal() and int(birth) > 0, 'INVALID_OWNER_IDENTITY')
    return pid, birth


def risk(points):
    xs, ys = zip(*points)
    slopes = [(ys[j] - ys[i]) / (xs[j] - xs[i]) for i in range(len(xs)) for j in range(i + 1, len(xs))]
    return dict(endpointMiB=median(ys[-3:]) - median(ys[:3]), slopeWindowMiB=median(slopes) * 60)


def evaluate(manifest, samples, profile):
    result = dict(identity=IDENTITY, status='INCOMPLETE_EVIDENCE', failures=[], errors=[], strata=[],
                  qualification='NOT_RUN', formalAdmission=False, policyActivated=False,
                  scope='PROPOSED_SIXTY_MINUTE_NUMERIC_SUBCHECK_ONLY',
                  admissionPrerequisites='NOT_EVALUATED: source/runtime/hardware identity, freeze chronology, original warmup/workload/events, resource lifetime and observer equivalence')
    try:
        require(manifest['identity'] == 'memory-long-window-numeric-input/1', 'INPUT_VERSION')
        host = manifest['host']; require(host in SCOPES and profile['scope'] == SCOPES[host], 'PROFILE_SCOPE')
        require(manifest['durationMs'] == 3600000 and type(manifest['durationMs']) is int
                and manifest['periodMs'] == 100 and type(manifest['periodMs']) is int, 'SAMPLING_PROFILE')
        require(finite(manifest['observedDurationMs']) and manifest['observedDurationMs'] >= 3600000,
                'INCOMPLETE_DURATION')
        schedule = manifest['minuteStrata']; required = manifest['requiredStrata']
        require(isinstance(schedule, list) and len(schedule) == 60
                and all(s is None or isinstance(s, str) and s.strip() for s in schedule), 'STRATUM_SCHEDULE')
        require(isinstance(required, list) and required and all(isinstance(s, str) and s.strip() for s in required)
                and len(required) == len(set(required)) and set(required) == {s for s in schedule if s is not None},
                'REQUIRED_STRATA_COVERAGE')
        persistent = [owner_id(o) for o in manifest['persistentOwners']]
        require(persistent and len(persistent) == len(set(persistent)), 'PERSISTENT_OWNER_SET')
        caps = dict(rssBytes=profile['existingRssHardCap'], privateBytes=profile['proposedPrivateCommitHardCap'])
        ceiling, budget = profile['qualificationPeakCeiling'], profile['privateDriftBudgetPerWindow']
        require(all(finite(v) and v > 0 for v in [*caps.values(), ceiling, budget])
                and budget <= ceiling <= min(caps.values()), 'INVALID_ENVELOPE')
        require(len(samples) == 36000, 'RAW_SLOT_COVERAGE')
        bins = [dict(tree={m: [] for m in METRICS}, owners={o: [] for o in persistent}) for _ in range(60)]
        peaks = {m: 0 for m in METRICS}; finite_owners = set(); previous_time = -1
        for index, sample in enumerate(samples):
            require(type(sample['slot']) is int and sample['slot'] == index, 'SLOT_ORDER')
            timestamp = sample['elapsedMs']
            require(finite(timestamp) and previous_time < timestamp and index * 100 <= timestamp < (index + 1) * 100,
                    'SLOT_TIMESTAMP')
            previous_time = timestamp; minute = index // 600
            require(sample['stratum'] == schedule[minute], 'PHASE_SCHEDULE_MISMATCH')
            tree = sample['tree']; processes = tree['processes']
            ids = [owner_id(o) for o in processes]
            require(len(ids) == len(set(ids)) and set(persistent) <= set(ids), 'MISSING_OR_REPLACED_OWNER')
            by_id = dict(zip(ids, processes)); finite_owners.update(set(ids) - set(persistent))
            for metric in METRICS:
                require(all(type(o[metric]) is int and o[metric] >= 0 for o in processes)
                        and type(tree[metric]) is int and tree[metric] >= 0, 'INVALID_MEMORY_BYTES')
                require(sum(o[metric] for o in processes) == tree[metric], 'INCOHERENT_PROCESS_SUM')
                peaks[metric] = max(peaks[metric], tree[metric])
                bins[minute]['tree'][metric].append(tree[metric] / MIB)
            for owner in persistent:
                bins[minute]['owners'][owner].append(by_id[owner]['privateBytes'] / MIB)
        # Missing comparable phases must not hide an already observed peak failure.
        result.update(host=host, peaksMiB={m: v / MIB for m, v in peaks.items()}, budgetMiB=budget,
                      nonpersistentOwners=[dict(pid=p, birth=b) for p, b in sorted(finite_owners)],
                      numericSlots=len(samples), minuteBins=60)
        for metric, value in peaks.items():
            peak = value / MIB
            code = 'FAIL_PEAK_BUDGET' if peak > caps[metric] else 'FAIL_CAPACITY_MARGIN' if peak > ceiling else None
            if code:
                result['failures'].append(dict(code=code, metric=metric, observedMiB=peak))
        for stratum in required:
            minutes = [i for i, value in enumerate(schedule) if value == stratum]
            require(len(minutes) >= 6 and minutes[-1] - minutes[0] >= 30,
                    'INSUFFICIENT_COMPARABLE_BINS:' + stratum)
            for minute in minutes:
                require(all(len(v) == 600 for v in bins[minute]['tree'].values()), 'MINUTE_COVERAGE')
            tree = risk([(i + .5, median(bins[i]['tree']['privateBytes'])) for i in minutes])
            rss = risk([(i + .5, median(bins[i]['tree']['rssBytes'])) for i in minutes])
            owners = [dict(pid=o[0], birth=o[1], **risk([(i + .5, median(bins[i]['owners'][o])) for i in minutes]))
                      for o in persistent]
            indices = dict(treeEndpoint=max(0, tree['endpointMiB']), treeSlopeWindow=max(0, tree['slopeWindowMiB']),
                           positiveOwnerEndpoints=sum(max(0, o['endpointMiB']) for o in owners),
                           positiveOwnerSlopeWindows=sum(max(0, o['slopeWindowMiB']) for o in owners))
            exceeded = [k for k, v in indices.items() if v > budget]
            result['strata'].append(dict(stratum=stratum, minuteIndices=minutes, indicesMiB=indices,
                                         exceeded=exceeded, owners=owners, rssDiagnostic=rss))
            if exceeded:
                result['failures'].append(dict(code='FAIL_PRIVATE_COMMIT_DRIFT', stratum=stratum, indices=exceeded))
        result['status'] = 'FAIL_PROPOSED_NUMERIC_ENVELOPE' if result['failures'] else 'WITHIN_PROPOSED_NUMERIC_ENVELOPE'
    except (ValueError, KeyError, TypeError, OverflowError) as error:
        result['errors'].append(str(error))
    return result


def attach(case, ref, result):
    require(case['id'] in {'P91-01-C3', 'P91-02-C3'} and result['identity'] == IDENTITY
            and result['scope'] == 'PROPOSED_SIXTY_MINUTE_NUMERIC_SUBCHECK_ONLY'
            and result['qualification'] == 'NOT_RUN' and result['formalAdmission'] is False
            and result['policyActivated'] is False, 'ATTACHMENT_SCOPE')
    require(set(ref) == {'path', 'sha256'} and isinstance(ref['path'], str)
            and isinstance(ref['sha256'], str) and len(ref['sha256']) == 64
            and all(c in '0123456789abcdef' for c in ref['sha256']), 'INVALID_REFERENCE')
    case.setdefault('profileRefs', []).append(dict(**ref, identity=IDENTITY, status=result['status'],
        qualification='NOT_RUN', formalAdmission=False, scope=result['scope']))
