"""Reconcile continuous native samples into the adopted fixed R18 window."""
from memory_acceptance_policy import require
from memory_long_window_v3 import evaluate as numeric, SCOPES

PERIOD = 100_000_000


def uint(n):
    return type(n) is int and n >= 0


def evaluate(receipt, samples, contract, profile):
    result = dict(identity='r18-memory-v3-numeric-result/1', status='INCOMPLETE_EVIDENCE',
                  errors=[], failures=[], qualification='NOT_RUN', formalAdmission=False,
                  scope='ACTIVE_SIXTY_MINUTE_NATIVE_NUMERIC_SUBCHECK_ONLY', policyActivated=True)
    peaks = dict(rssBytes=0, privateBytes=0)
    try:
        require(receipt['identity'] == 'r18-memory-observation/1', 'COLLECTOR_VERSION')
        host = receipt['host']
        helpers=set(contract['finiteHelperNames'])
        require(host in SCOPES and profile['scope'] == SCOPES[host], 'HOST_SCOPE')
        require(receipt['preset'] in ('mixed', '2d', '3d'), 'PRESET')
        require(receipt['status'] == 'RECORDED' and receipt['changedInputs'] == [], 'COLLECTION_FAILED')
        root = (receipt['owner']['pid'], receipt['owner']['birth'])
        regular = []
        previous = None
        final_seen = False
        for row in samples:
            require(row['kind'] in ('regular', 'final') and not final_seen, 'NATIVE_SLOT_COVERAGE')
            require(all(uint(row[k]) for k in ('slot','dueNs','startedNs','endedNs')), 'NATIVE_TIME_TYPE')
            require(row['slot'] == len(regular), 'NATIVE_SLOT_COVERAGE')
            require((row['kind'] == 'final' or 0 <= row['startedNs']-row['dueNs'] < PERIOD)
                    and 0 <= row['endedNs']-row['startedNs'] < PERIOD, 'NATIVE_CADENCE')
            if previous:
                require(row['dueNs']-previous['dueNs'] == PERIOD
                        and row['startedNs'] >= previous['endedNs'], 'NATIVE_CADENCE')
            require(row['sample']['status'] == 'MEASURED', 'NATIVE_UNAVAILABLE')
            tree = row['sample']['observation']
            require(tree['version'] == 'owned-process-native-snapshot/2' and tree['status'] == 'MEASURED'
                    and tree['uncertainAncestry'] == [], 'NATIVE_OWNERSHIP')
            require((tree['rootPid'], tree['rootBirth']) == root, 'ROOT_CHANGED')
            a, b = int(tree['beforeUnixNs']), int(tree['afterUnixNs'])
            require(0 < a <= b and b-a < PERIOD, 'NATIVE_WALL_TIME')
            if previous:
                old = previous['sample']['observation']
                require(a >= int(old['afterUnixNs']), 'NATIVE_WALL_TIME')
                require(abs((a-int(old['beforeUnixNs']))-(row['startedNs']-previous['startedNs'])) < 5_000_000,
                        'WALL_CLOCK_DISCONTINUITY')
            keys = []
            for p in tree['processes']:
                key = (p['pid'],p['birthFileTime100ns']);keys.append(key)
                require(type(key[0]) is int and 0 < key[0] < 2**32 and isinstance(key[1],str)
                        and key[1].isascii() and key[1].isdecimal() and int(key[1]) > 0
                        and p['snapshotBirth'] == key[1] and p['status'] == 'MEASURED', 'PROCESS_IDENTITY')
                require(all(uint(p[m]) for m in peaks), 'INVALID_COUNTER')
            require(len(keys) == len(set(keys)) == len({k[0] for k in keys}) and root in keys,
                    'DUPLICATE_OR_MISSING_ROOT')
            for m in peaks:
                require(uint(tree[m]) and tree[m] == sum(p[m] for p in tree['processes']), 'INCOHERENT_SUM')
                peaks[m] = max(peaks[m],tree[m])
            if row['kind'] == 'regular':regular.append(row)
            else:final_seen = True
            previous = row
        require(regular and final_seen, 'NATIVE_FINAL_MISSING')
        result['nativeSlots'] = len(regular)
        # Preflight deliberately fails duration admission, after raw peaks are retained.
        require(receipt['preflight'] is False, 'PREFLIGHT_NOT_SIXTY_MINUTES')
        warm = receipt['warmup'];window = receipt['window']
        require(warm['status'] == 'COMPLETE' and type(warm['frames']) is int and warm['frames'] == 600
                and warm['startedAt'] < warm['endedAt'] <= window['beginUnixMs'], 'FIXED_WARMUP_MISSING')
        require(int(regular[0]['sample']['observation']['beforeUnixNs']) <= warm['startedAt']*1_000_000,
                'WARMUP_NATIVE_COVERAGE')
        require(window['elapsedMs'] >= 3600000 and window['endUnixMs']-window['beginUnixMs'] >= 3600000,
                'INCOMPLETE_DURATION')
        first = next((i for i,r in enumerate(regular)
                      if int(r['sample']['observation']['beforeUnixNs']) >= window['beginUnixMs']*1_000_000), None)
        require(first is not None and len(regular)-first >= 36001, 'MEASURED_SLOT_COVERAGE')
        selected = regular[first:first+36000];origin = selected[0]['dueNs']
        require(regular[first+36000]['dueNs']-origin == 3600*1_000_000_000, 'INCOMPLETE_DURATION')
        spec = contract['hosts'][host];events = receipt['events']
        require(len(events) == len(spec['events']), 'ORIGINAL_EVENT_COVERAGE')
        for event, expected in zip(events,spec['events']):
            due = expected['atSeconds']*1000
            require(event['kind'] == expected['kind'] and event['status'] == 'PASS', 'ORIGINAL_EVENT_FAILED')
            require(due <= event['startedMs'] < due+60000 and event['startedMs'] <= event['completedMs'] < due+120000,
                    'EVENT_OUTSIDE_FROZEN_TRANSITION')
        schedule = [None if i in spec['transitionMinutes'] else contract['stratum'] for i in range(60)]
        processes = selected[0]['sample']['observation']['processes']
        persistent = [(p['pid'],p['birth']) for p in receipt['persistentOwners']]
        require(persistent and len(persistent)==len(set(persistent)) and root in persistent, 'PERSISTENT_COHORT')
        require(receipt['cohort']['status']=='MEASURED'
                and int(receipt['cohort']['afterUnixNs']) <= window['beginUnixMs']*1_000_000+999999,
                'COHORT_NOT_FROZEN_BEFORE_WINDOW')
        expected={(p['pid'],p['birthFileTime100ns']) for p in receipt['cohort']['processes']
                  if p['name'].lower() not in helpers or p['pid']==root[0]}
        require(set(persistent)==expected, 'PERSISTENT_COHORT')
        converted = [];helper_slots = {}
        for i,row in enumerate(selected):
            tree = row['sample']['observation'];ps = []
            for p in tree['processes']:
                key = (p['pid'],p['birthFileTime100ns'])
                require(key in persistent or p['name'].lower() in helpers, 'UNDECLARED_PERSISTENT_OWNER')
                if key not in persistent:helper_slots.setdefault(key,[]).append(i)
                ps.append(dict(pid=p['pid'],birth=key[1],rssBytes=p['rssBytes'],privateBytes=p['privateBytes']))
            converted.append(dict(slot=i,elapsedMs=(row['startedNs']-origin)/1e6,stratum=schedule[i//600],
                tree=dict(rssBytes=tree['rssBytes'],privateBytes=tree['privateBytes'],processes=ps)))
        for key,slots in helper_slots.items():
            require(len(slots)<36000, 'HELPER_IS_PERSISTENT_OWNER')
            require(slots==list(range(slots[0],slots[-1]+1)), 'HELPER_IDENTITY_REAPPEARED')
        result['finiteHelperEpisodes']=[dict(pid=k[0],birth=k[1],firstSlot=v[0],lastSlot=v[-1],samples=len(v))
                                        for k,v in helper_slots.items()]
        manifest = dict(identity='memory-long-window-numeric-input/1',host=host,durationMs=3600000,periodMs=100,
                        observedDurationMs=3600000,minuteStrata=schedule,requiredStrata=[contract['stratum']],
                        persistentOwners=[dict(pid=p,birth=b) for p,b in persistent])
        answer = numeric(manifest,converted,profile)
        result['numeric'] = answer
        result['errors'].extend(answer['errors']);result['failures'].extend(answer['failures'])
        result['status'] = ('INCOMPLETE_EVIDENCE' if result['errors'] else
                            'FAIL_NATIVE_NUMERIC_ENVELOPE' if result['failures'] else 'WITHIN_NATIVE_NUMERIC_ENVELOPE')
    except (ValueError,KeyError,TypeError,IndexError,OverflowError) as error:
        result['errors'].append(str(error))
    # Preserve already observed startup/warmup/transition peaks even on later gaps.
    result['allObservedPeaksMiB'] = {m:v/1048576 for m,v in peaks.items()}
    for m,peak in result['allObservedPeaksMiB'].items():
        cap = profile['existingRssHardCap' if m == 'rssBytes' else 'proposedPrivateCommitHardCap']
        code = 'FAIL_PEAK_BUDGET' if peak > cap else 'FAIL_CAPACITY_MARGIN' if peak > profile['qualificationPeakCeiling'] else None
        if code:result['failures'].append(dict(code=code,metric=m,observedMiB=peak,scope='ALL_OBSERVED_SAMPLES'))
    if result['failures'] and not result['errors']:result['status']='FAIL_NATIVE_NUMERIC_ENVELOPE'
    return result
