"""Supplement native wall scopes with recorded thread clocks; never interpolate."""
import collections
import hashlib
import json
import math
import pathlib
import sys


def read(path):
    return json.loads(pathlib.Path(path).read_text(encoding='utf8'))


def sha(path):
    return hashlib.sha256(pathlib.Path(path).read_bytes()).hexdigest()


def union(rows):
    out = []
    for lo, hi in sorted(rows):
        assert math.isfinite(lo) and math.isfinite(hi) and lo <= hi
        if lo == hi:
            continue
        if out and lo <= out[-1][1]:
            out[-1][1] = max(hi, out[-1][1])
        else:
            out.append([lo, hi])
    return out


def length(rows):
    return sum(b - a for a, b in union(rows)) / 1000


def contained(event, windows):
    return any(lo <= event['ts'] and event['ts'] + event['dur'] <= hi for lo, hi in windows)


def validate(event, thread=True):
    assert all(math.isfinite(event[k]) for k in ('ts', 'dur')) and event['dur'] > 0
    if not thread:
        return
    assert ('tts' in event) == ('tdur' in event), 'PARTIAL_THREAD_CLOCK'
    if 'tts' in event:
        assert all(math.isfinite(event[k]) for k in ('tts', 'tdur'))
        assert event['tdur'] >= 0 and event['tdur'] <= event['dur'] + 2, 'THREAD_CLOCK_RANGE'


def stats(events, thread=True):
    for event in events:
        validate(event, thread)
    if not thread:
        return dict(events=len(events),wallUnionMs=length([[e['ts'],e['ts']+e['dur']] for e in events]),
                    threadStatus='NOT_COMPUTED_TRACE_CLOCK_VALIDATION_FAILED')
    measured = [e for e in events if 'tts' in e]
    missing = [e for e in events if 'tts' not in e]
    wall = length([[e['ts'], e['ts'] + e['dur']] for e in events])
    measured_wall = length([[e['ts'], e['ts'] + e['dur']] for e in measured])
    thread = length([[e['tts'], e['tts'] + e['tdur']] for e in measured])
    # Quantization may differ by a microsecond per event. Preserve, do not clamp.
    assert thread <= measured_wall + .002 * len(measured)
    return dict(events=len(events),wallUnionMs=wall,clockedEvents=len(measured),
                clockedWallUnionMs=measured_wall,recordedThreadUnionMs=thread,
                clockedWallMinusThreadMs=measured_wall-thread,
                missingThreadEvents=len(missing),missingThreadWallUnionMs=length(
                    [[e['ts'],e['ts']+e['dur']] for e in missing]))


def gc(event):
    return event['name'] in ('MinorGC','MajorGC') or event['name'].startswith('V8.GC') or (
        event['name']=='ThreadControllerImpl::RunTask' and any(x in event.get('args',{}).get('src_file','')
            for x in ('cppgc','v8/src/heap/')))


def frame_key(frame):
    return tuple(frame.get(k) for k in ('url','functionName','lineNumber','columnNumber'))


def controls():
    checks=[]
    one=dict(name='MinorGC',ts=0,dur=10,tts=50,tdur=7)
    nested=dict(name='V8.GC_SCAVENGER',ts=2,dur=5,tts=51,tdur=4)
    s=stats([one,nested]);assert s['wallUnionMs']==.01 and s['recordedThreadUnionMs']==.007
    checks.append('nested-clock-unions-not-summed')
    s=stats([dict(name='Paint',ts=0,dur=10)]);assert s['missingThreadEvents']==1 and s['clockedEvents']==0
    checks.append('missing-clock-not-zero-cpu')
    assert not contained(one,[[1,11]]) and contained(one,[[0,10]])
    checks.append('partial-wait-event-not-proportionally-scaled')
    assert length([[0,10],[5,15]])==.015
    checks.append('overlapping-episodes-unioned')
    for key,value in [('dur',-1),('tdur',13),('tts',float('nan'))]:
        bad=dict(one);bad[key]=value
        try:validate(bad)
        except AssertionError:checks.append('reject-'+key)
        else:raise AssertionError(key)
    bad=dict(one);del bad['tdur']
    try:validate(bad)
    except AssertionError:checks.append('reject-partial-clock')
    else:raise AssertionError('partial clock')
    return checks


def main():
    folder=pathlib.Path(sys.argv[1]).resolve();hashes={}
    def bound(path):
        path=pathlib.Path(path).resolve();data=read(path);hashes[str(path)]=sha(path)
        for key,value in data.get('hashes',{}).items():
            assert sha(key)==value,key
            hashes[key]=value
        return data
    contract_path=pathlib.Path('docs/development/contracts/N08-NATIVE-THREAD-CLOCK.json').resolve()
    contract=bound(contract_path)
    for path,h in contract['sourceHashes'].items():assert sha(path)==h,path;hashes[path]=h
    stable=bound(folder/'native-execution-steady-analysis.json')
    mapped=bound(folder/'native-execution-all-callback-map.json')
    fence=bound(folder/'fence-callback-analysis.json')
    trace=bound(folder/'gpu-service-trace.json')
    raw=bound(folder/'result.json')
    assert raw['status']=='PASS' and raw['retirement']==dict(checked=13,alive=[]) and len(raw['inputs'])==120
    renderer=fence['renderer'];bounds=[stable['stableBoundsUs']]
    all_events=[e for e in trace['traceEvents'] if (e.get('pid'),e.get('tid'))==(renderer['pid'],renderer['tid'])
                and e.get('ph')=='X' and e.get('dur',0)>0]
    assert all_events and any(e['name']=='SerializedScriptValueFactory::deserialize' for e in all_events)
    events=[e for e in all_events if contained(e,bounds)]
    anomalies=[]
    for e in events:
        validate(e,False)
        try:validate(e)
        except AssertionError as error:anomalies.append(dict(event=e,reason=str(error)))
    clocks_valid=not anomalies
    waits=union([[s['cacheTaskEnd']-s['cacheWaitMs']*1000,s['cacheTaskEnd']] for s in fence['segments']])
    callback_sources={frame_key(row['frame']):row['mapped'] for row in mapped['rows']}
    names={'deserialize':lambda e:e['name']=='SerializedScriptValueFactory::deserialize',
           'gc':gc,'minor_gc':lambda e:e['name']=='MinorGC','major_gc':lambda e:e['name']=='MajorGC',
           'gpu_sync_wait':lambda e:e['name'] in ('ImplementationBase::WaitForCmd','CommandBufferHelper::Finish','CommandBufferProxyImpl::WaitForGetOffset'),
           'browser_layout_paint':lambda e:e['name'] in ('Layerize','Layout','Paint','PrePaint','UpdateLayoutTree','HitTest'),
           'message_port_inclusive':lambda e:e['name']=='MessagePort::Accept',
           'callback_inclusive':lambda e:e['name']=='FunctionCall',
           'top_level_tasks':lambda e:e['name']=='ThreadControllerImpl::RunTask'}
    result={}
    for cohort,rows in [('stable_complete',events),('wholly_inside_cache_wait',[e for e in events if contained(e,waits)])]:
        result[cohort]={name:stats([e for e in rows if predicate(e)],clocks_valid) for name,predicate in names.items()}
    # GC episode grouping uses wall union to avoid counting every nested V8 subphase.
    gc_events=[e for e in events if gc(e)]
    episodes=union([[e['ts'],e['ts']+e['dur']] for e in gc_events]);groups=collections.defaultdict(list)
    episode_rows=[]
    for lo,hi in episodes:
        enclosing=[e for e in events if e['ts']<=lo and hi<=e['ts']+e['dur'] and
            (names['deserialize'](e) or names['gpu_sync_wait'](e) or e['name']=='FunctionCall')]
        chosen=min(enclosing,key=lambda e:(0 if names['deserialize'](e) else 1 if names['gpu_sync_wait'](e) else 2,e['dur'])) if enclosing else None
        source=None
        if chosen and chosen['name']=='FunctionCall':
            source=callback_sources.get(frame_key(chosen.get('args',{}).get('data',{})))
            label='callback:'+((source or {}).get('source','unmapped'))+':'+str((source or {}).get('line','?'))
        else:label=chosen['name'] if chosen else 'outside_traced_callback_decode_wait'
        members=[e for e in gc_events if lo<=e['ts'] and e['ts']+e['dur']<=hi]
        groups[label].extend(members);episode_rows.append(dict(wallUs=[lo,hi],enclosure=label,source=source,**stats(members,clocks_valid)))
    grouped={k:stats(v,clocks_valid) for k,v in groups.items()}
    assert abs(sum(g['wallUnionMs'] for g in grouped.values())-result['stable_complete']['gc']['wallUnionMs'])<1e-6
    minor=[e for e in events if e['name']=='MinorGC']
    reclaimed=sum(max(0,e.get('args',{}).get('usedHeapSizeBefore',0)-e.get('args',{}).get('usedHeapSizeAfter',0)) for e in minor)
    # Keep original exclusive wall accounting intact; inclusive CPU scopes above cannot be added.
    checks=controls();hashes[str(pathlib.Path(__file__).resolve())]=sha(__file__)
    for name in ('native-thread-clock-analysis.log','native-thread-clock-before-anomaly-report.py'):
        path=pathlib.Path('artifacts/engine-product/N08')/name;hashes[str(path.resolve())]=sha(path)
    record=dict(identity='n08-native-thread-clock-analysis/1',status='WALL_GC_ENCLOSURES_VALIDATED_THREAD_CLOCK_REJECTED' if anomalies else 'THREAD_CLOCK_AND_GC_ENCLOSURES_VALIDATED',qualification='NOT_RUN',
        threadClockStatus='FAIL' if anomalies else 'PASS',threadClockAnomalies=anomalies,
        boundsUs=bounds[0],stableDurationMs=stable['stableDurationMs'],renderer=renderer,
        sourceStableCachePartition=stable['stableCache']['exclusiveMs'],cohorts=result,gcEnclosures=grouped,gcEpisodes=episode_rows,
        minorHeapReclaimedBytes=reclaimed,controls=checks,retirement=raw['retirement'],input=raw['measurement']['input'],
        productionChanged=False,limitations=[
            'Inclusive scope unions overlap across categories and must not be summed. Original exclusive wall partition remains authoritative for cache-wait shares.',
            'Thread clock validation failed: some recorded thread durations exceed wall durations. No CPU totals or wall-minus-CPU inference computed for this trace; anomalies and original failure are preserved. Root cause is not established.',
            'Missing thread clocks are explicitly unmeasured, not zero. Partial stable/cache boundary events are excluded from contained cohorts without proportional interpolation.',
            'GC enclosure shows where a pause occurred, not which allocation site created the garbage. Heap reclaimed is cumulative collection volume, not live memory or leak growth.',
            'Existing first8input diagnostic trace includes profiler/observer overhead; full120scalar and process retirement remain bound. No new ordinary latency or flicker qualification.'],hashes=hashes)
    out=folder/'native-thread-clock-analysis.json'
    with out.open('x',encoding='utf8') as f:json.dump(record,f,indent=2);f.write('\n')
    print(json.dumps(dict(path=str(out),status=record['status'],threadClockAnomalies=len(anomalies),cohorts=result,gcEnclosures=grouped,minorHeapReclaimedBytes=reclaimed,controls=checks)))


if __name__=='__main__':main()
