"""Fixed original-workload control-memory numeric subcheck; no admission claims."""
from statistics import median

MIB = 1048576
PERIOD = 100_000_000


def require(ok, code):
    if not ok:
        raise ValueError(code)


def uint(value):
    return type(value) is int and value >= 0


def birth(value):
    return isinstance(value, str) and value.isascii() and value.isdecimal() and int(value) > 0


def windows(events, mode, preset):
    require(mode in ('source', 'bundled') and preset in ('2d', '3d', 'mixed'), 'ENTRY_PRESET')
    require(isinstance(events, list) and len(events) == 48, 'COMPLETE_ACTOR_EVENT_COUNT')
    expected = [(p, phase, direction, block, boundary)
                for p in ('2d', '3d', 'mixed') for phase in ('warm', 'measured')
                for direction in ('forward', 'restore') for block in range(1 if phase == 'warm' else 3)
                for boundary in ('begin', 'end')]
    previous = None
    pairs = []
    for index, (event, label) in enumerate(zip(events, expected)):
        require(event['identity'] == 'r17-memory-window-event/1' and event['mode'] == mode
                and type(event['sequence']) is int and event['sequence'] == index
                and type(event['operations']) is int and event['operations'] == 8, 'EVENT_IDENTITY')
        require(type(event['block']) is int and tuple(event[k] for k in ('preset','phase','direction','block','boundary')) == label,
                'WORKLOAD_GROUP_ORDER')
        a,b = event['beforeUnixMs'],event['afterUnixMs']
        require(uint(a) and uint(b) and 0 < a <= b and birth(event['monotonicNs']), 'EVENT_TIME')
        if previous:
            require(a >= previous['afterUnixMs'] and int(event['monotonicNs']) > int(previous['monotonicNs']), 'EVENT_CLOCK_ORDER')
        if label[-1] == 'end':
            require(previous['afterUnixMs'] < a, 'EMPTY_GROUP')
            if event['preset'] == preset and event['phase'] == 'measured':
                pairs.append(dict(direction=event['direction'], block=event['block'],
                                  start=(previous['afterUnixMs']+1)*1_000_000, end=a*1_000_000))
        previous = event
    return pairs


def evaluate(manifest, events, samples, profile):
    result = dict(identity='r17-memory-v3-numeric-result/1',status='INCOMPLETE_EVIDENCE', errors=[],failures=[],alerts=[],
                  originalCase='P89-02-C2',scope='CONTROL_PROCESS_FIXED_WORKLOAD_NUMERIC_SUBCHECK_ONLY', groups=[],qualification='NOT_RUN',formalAdmission=False)
    peaks={'rssBytes':0,'privateBytes':0};tree_peaks=dict(peaks);seen=[]
    try:
        require(manifest['identity']=='r17-memory-v3-numeric-input/1','INPUT_VERSION')
        require(profile['scope']=='R17 control process only','CONTROL_SCOPE')
        expected=dict(existingRssHardCap=1024,proposedPrivateCommitHardCap=1024,
                      qualificationPeakCeiling=819.2,privateDriftBudgetPerWindow=20.48)
        require(all(type(profile[k]) in (int,float) and profile[k]==v for k,v in expected.items()),'ADOPTED_CONTROL_BUDGET')
        target=manifest['control'];pid,born=target['pid'],target['birth']
        require(type(pid) is int and 0<pid<2**32 and birth(born),'CONTROL_IDENTITY')
        groups=windows(events,manifest['mode'],manifest['preset'])
        for g in groups:g['private']=[];g['rss']=[]
        require(isinstance(samples,list) and samples,'MISSING_NATIVE_SAMPLES')
        previous=None;root=None
        first,last=None,None
        for index,row in enumerate(samples):
            require(type(row['slot']) is int and row['slot']==index,'NATIVE_SLOT_COVERAGE')
            require(all(uint(row[k]) for k in ('dueNs','startedNs','endedNs')),'NATIVE_TIME')
            require(0<=row['startedNs']-row['dueNs']<=PERIOD and 0<=row['endedNs']-row['startedNs']<=PERIOD,'NATIVE_CADENCE')
            if previous:
                require(row['dueNs']-previous['dueNs']==PERIOD and row['startedNs']>=previous['endedNs'],'NATIVE_CADENCE')
            require(row['sample']['status']=='MEASURED','NATIVE_UNAVAILABLE')
            tree=row['sample']['observation']
            require(tree['version']=='owned-process-native-snapshot/2' and tree['status']=='MEASURED'
                    and tree['uncertainAncestry']==[],'NATIVE_OWNERSHIP')
            identity=(tree['rootPid'],tree['rootBirth'])
            if root is None:root=identity
            require(identity==root,'NATIVE_ROOT_CHANGED')
            require(birth(tree['beforeUnixNs']) and birth(tree['afterUnixNs']),'NATIVE_WALL_TIME')
            a,b=int(tree['beforeUnixNs']),int(tree['afterUnixNs'])
            require(a<=b and b-a<=PERIOD and (last is None or a>=last),'NATIVE_WALL_TIME')
            if first is None:first=a
            last=b
            processes=tree['processes'];keys=[];selected=None
            for p in processes:
                k=(p['pid'],p['birthFileTime100ns']);keys.append(k)
                require(type(k[0]) is int and 0<k[0]<2**32 and birth(k[1]) and p['snapshotBirth']==k[1]
                        and p['status']=='MEASURED' and all(uint(p[m]) for m in peaks),'NATIVE_PROCESS')
                if k==(pid,born):selected=p
            require(len(keys)==len(set(keys)) and len(keys)==len({p[0] for p in keys}) and root in keys,'NATIVE_DUPLICATE_OR_MISSING_ROOT')
            for m in peaks:
                require(uint(tree[m]) and tree[m]==sum(p[m] for p in processes),'NATIVE_SUM')
                tree_peaks[m]=max(tree_peaks[m],tree[m])
                if selected:peaks[m]=max(peaks[m],selected[m])
            if selected:
                require(pid!=root[0] and selected['parent']==root[0],'CONTROL_NOT_DIRECT_ACTOR_CHILD')
                seen.append(index)
            for g in groups:
                # No interpolation or waiting for a favorable post-operation point.
                if a>=g['start'] and b<g['end']:
                    require(selected is not None,'MISSING_CONTROL_IN_GROUP')
                    g['private'].append(selected['privateBytes']/MIB);g['rss'].append(selected['rssBytes']/MIB)
            previous=row
        require(seen and seen==list(range(seen[0],seen[-1]+1)),'CONTROL_REAPPEARED_OR_MISSING')
        require(first<=min(g['start'] for g in groups) and last>=max(g['end'] for g in groups),'INCOMPLETE_WINDOW')
        endpoint,slope_window=0,0
        for direction in ('forward','restore'):
            selected=[g for g in groups if g['direction']==direction]
            require(len(selected)==3 and all(g['private'] for g in selected),'MISSING_COMPARABLE_GROUP')
            values=[median(g['private']) for g in selected];rss=[median(g['rss']) for g in selected]
            delta=values[-1]-values[0]
            slope=median((values[j]-values[i])/(j-i) for i in range(3) for j in range(i+1,3))*3
            endpoint+=max(0,delta);slope_window+=max(0,slope)
            result['groups'].append(dict(direction=direction,mediansMiB=values,sampleCounts=[len(g['private']) for g in selected],
                privateDeltaMiB=delta,privateSlopeWindowMiB=slope,rssDeltaMiB=rss[-1]-rss[0]))
            if rss[-1]-rss[0]>64:result['alerts'].append(dict(code='R17_RSS_GROWTH_ALERT',direction=direction,observedMiB=rss[-1]-rss[0]))
        budget=profile['privateDriftBudgetPerWindow']
        result['growthRiskMiB']=dict(positiveStageEndpoints=endpoint,positiveStageSlopeWindows=slope_window)
        if max(endpoint,slope_window)>budget:result['failures'].append(dict(code='FAIL_PRIVATE_COMMIT_DRIFT',budgetMiB=budget))
        result.update(control=dict(pid=pid,birth=born),mode=manifest['mode'],preset=manifest['preset'])
    except (ValueError,KeyError,TypeError,IndexError,OverflowError) as error:
        result['errors'].append(str(error))
    # Preserve any already observed over-budget peak even if a later slot/group
    # is missing. Absence of a target process is never a measured zero peak.
    if seen:
        result['peaksMiB']={k:v/MIB for k,v in peaks.items()}
        result['diagnosticTreePeaksMiB']={k:v/MIB for k,v in tree_peaks.items()}
        result['peakCoverage']='PARTIAL_EVIDENCE' if result['errors'] else 'COMPLETE_SAMPLED_WINDOW'
        for metric,peak in peaks.items():
            if peak/MIB>1024:result['failures'].append(dict(code='FAIL_PEAK_BUDGET',metric=metric,observedMiB=peak/MIB))
            elif peak/MIB>819.2:result['failures'].append(dict(code='FAIL_CAPACITY_MARGIN',metric=metric,observedMiB=peak/MIB))
    if not result['errors']:
        result['status']='FAIL_CONTROL_NUMERIC_ENVELOPE' if result['failures'] else 'WITHIN_CONTROL_NUMERIC_ENVELOPE'
    return result


def attach(case, reference, result):
    require(case['id']=='P89-02-C2' and result['identity']=='r17-memory-v3-result/1'
            and result['qualification']=='NOT_RUN' and result['formalAdmission'] is False,'ORIGINAL_CASE_ATTACHMENT')
    require(set(reference)=={'path','sha256'} and isinstance(reference['path'],str)
            and isinstance(reference['sha256'],str) and len(reference['sha256'])==64
            and all(c in '0123456789abcdef' for c in reference['sha256']),'INVALID_RESULT_REFERENCE')
    case.setdefault('profileRefs',[]).append(dict(**reference,identity=result['identity'],status=result['status'],
        scope='CONTROL_PROCESS_FIXED_WORKLOAD_NUMERIC_SUBCHECK_ONLY',memoryAcceptancePolicy=result['memoryAcceptancePolicy'],
        qualification='NOT_RUN',formalAdmission=False))
