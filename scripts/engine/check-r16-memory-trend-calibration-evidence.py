"""Audit a completed calibration pair, preserving idle/active scope and all data."""
import argparse
import hashlib
import importlib.util
import json
from pathlib import Path
import tempfile
import traceback

ROOT=Path(__file__).resolve().parents[2]
spec=importlib.util.spec_from_file_location('memory',ROOT/'scripts/engine/evaluate-r16-memory-lifecycle.py')
memory=importlib.util.module_from_spec(spec);spec.loader.exec_module(memory)


def read(path):
    return json.loads(Path(path).read_text(encoding='utf8'))


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('receipt',type=Path)
    args=parser.parse_args()
    result=read(args.receipt)
    out=Path(tempfile.mkdtemp(prefix='audit-',dir=args.receipt.parent))
    hashes={};cases=[];cache={}

    def bind(path,expected=None):
        path=(ROOT/path).resolve()
        if path not in cache:cache[path]=hashlib.sha256(path.read_bytes()).hexdigest()
        digest=cache[path]
        if expected is not None:assert digest==expected,str(path)
        hashes[str(path)]=digest
        return path

    def case(name,fn):
        try:cases.append({'id':name,'status':'PASS','details':fn()})
        except Exception:cases.append({'id':name,'status':'FAIL','error':traceback.format_exc()})

    bind(args.receipt);bind(Path(__file__));bind(Path(memory.__file__))
    arms=result['arms']

    def closure():
        assert result['status']=='COLLECTED_PENDING_CALIBRATION' and result['qualification']=='NOT_RUN'
        assert result['failure'] is None and not result['changedInputs']
        assert [a['arm'] for a in arms]==['active','idle']
        for p,h in (result['hashes']|result['artifactHashes']).items():bind(Path(p),h)
        environments=[];versions=[]
        for arm in arms:
            gate=read(arm['gate'])
            assert gate['status']=='PASS' and not gate['failures'] and not gate['skips'] and not gate['changedInputs']
            for p,h in (gate['hashes']|gate['artifactHashes']).items():bind(Path(p),h)
            raw=Path(arm['raw'])
            generated=Path(arm['timeline']).parents[1]/'collector.ts'
            manifest=read(generated.with_name('method.json'))
            original=ROOT/'scripts/engine/check-r16-ui-audio-workbench-lifecycle.ts'
            source=original.read_text(encoding='utf8')
            for change in manifest['basePatches']+manifest['patches']+manifest['calibrationPatches']:
                assert source.count(change['original'])==change['occurrences']
                source=source.replace(change['original'],change['replacement'])
            assert source==generated.read_text(encoding='utf8')
            assert hashlib.sha256(generated.read_bytes()).hexdigest()==manifest['generatedSha256']
            assert manifest['calibrationArm']==arm['arm']
            before=read(arm['environmentBefore']);after=read(arm['environmentAfter'])
            assert before==after and before['cpu'] and before['gpu'] and before['power']
            environments.append(before)
            actual=read(raw/'workbench-result.json')
            assert actual['status']=='PASS' and actual['cycles']==39
            assert not actual['errors'] and not [e for e in actual['consoleErrors'] if e['level']>=3]
            versions.append(actual['versions'])
        assert environments[0]==environments[1] and versions[0]==versions[1]
        assert (arms[0]['rootPid'],arms[0]['rootBirth'])!=(arms[1]['rootPid'],arms[1]['rootBirth'])
        return {'parents':2,'matchingBeforeAfterHardware':True,'sameElectronV8':True,
                'currentBindings':len(hashes),'originalAndGeneratedSources':'EXACT_PATCH_RECONSTRUCTION'}

    case('current-sources-independent-parents-and-recorded-environment',closure)

    def active():
        arm=arms[0];raw=Path(arm['raw']);cycles=read(raw/'cycles.json')
        manifest=read(Path(arm['timeline']).parents[1]/'method.json')
        evaluated=memory.evaluate(cycles,manifest)
        assert evaluated['observedResourceAndWorkChecks']=='PASS',evaluated['failures']
        assert evaluated['cycles']==39 and evaluated['warmupCycles']==9 and evaluated['measuredCycles']==30
        assert sum(len(c['frames']) for c in cycles)==4680
        return {'cycles':39,'warmup':9,'measured':30,'frames':4680,'ticks':evaluated['committedTicks'],
                'audioPairs':1248,'maximumCloseMs':evaluated['closeMaxMs'],'rssAlert':evaluated['rssAlert']['status'],
                'qualification':evaluated['qualification']}

    case('original-active-work-resource-and-immediate-close-assertions',active)

    def schedule():
        active_rows=read(Path(arms[0]['raw'])/'cycles.json')
        idle_rows=read(Path(arms[1]['raw'])/'cycles.json')
        planned=read(args.receipt.parent/'schedule.json')
        assert len(active_rows)==len(idle_rows)==len(planned)==39
        captures=0;late=[]
        for index,(a,b,plan) in enumerate(zip(active_rows,idle_rows,planned)):
            assert a['cycle']==b['cycle']==plan['cycle']==index
            assert b['calibrationArm']=='idle' and b['gameWorkload'] is False
            assert (a['dpi'],a['liveTransitionDpi'])==(b['dpi'],b['liveTransitionDpi'])
            assert len(a['frames'])==len(b['frames'])==len(plan['frames'])==120
            for source,control,p in zip(a['frames'],b['frames'],plan['frames']):
                assert source['frame']==control['frame']==p['frame']
                assert source['dpi']==control['dpi']==p['dpi']
                assert source['captureClip']==control['captureClip']==p['clip']
                for k in ['width','height']:assert source['contentBounds'][k]==control['contentBounds'][k]==p['contentBounds'][k]
                assert len(source['captures'])==len(control['captures'])==len(p['attempts'])
                for s,c,q in zip(source['captures'],control['captures'],p['attempts']):
                    assert s['attempt']==c['attempt']==q['attempt']
                    offset=s['captureStarted']-a['openedAt']
                    assert 0<=offset==q['startOffsetMs']
                    assert abs(c['deadline']-(b['openedAt']+offset))<1e-7
                    lag=c['captureStarted']-c['deadline']
                    assert abs(lag-c['latenessMs'])<1e-7 and 0<=lag<=250
                    assert c['completedAt']>=c['captureStarted'] and c['sha256']
                    late.append(lag);captures+=1
            for field,planfield in [('beforeCloseAt','beforeCloseOffsetMs'),('closedAt','closedOffsetMs')]:
                offset=a[field]-a['openedAt'];assert offset==plan[planfield]
                lag=b[field]-b['openedAt']-offset
                if field=='closedAt' and result['identity']=='r16-memory-trend-calibration/2':
                    assert b['schedulingVersion']==2 and lag>=-1e-7
                    assert abs(lag-b['postQueryBoundaryLatenessMs'])<1e-7
                    observations=read(Path(arms[1]['raw'])/'process-observations.json')
                    observation=next(o for o in observations if o['label']=='before-close-'+str(index))
                    elapsed=observation['attempts'][-1]['completedAt']-observation['attempts'][0]['startedAt']
                    assert elapsed==b['beforeCloseObserverElapsedMs']
                else:
                    assert -1e-7<=lag<=250;late.append(lag)
            for state in [b['before'],b['after']]:
                assert state['workbench'] and not state['gameUI']
                assert state['runtime'] is None or state['runtime']['status']!='running'
            assert b['audioClosed']['liveCursors']==0 and not b['audioClosed']['contexts']
            for field in ['beforeCloseTree','afterCloseTree']:
                tree=b[field]
                assert tree['status']=='MEASURED' and not tree['uncertainAncestry']
                assert (tree['rootPid'],tree['rootBirth'])==(arms[1]['rootPid'],arms[1]['rootBirth'])
                assert not any(p['name'].lower() in ['game-runtime.exe','ui-runtime-v2.exe','studio-host-clock.exe'] for p in tree['processes'])
                for metric in ['rssBytes','privateBytes']:assert tree[metric]==sum(p[metric] for p in tree['processes'])
            assert b['maximumStartLatenessMs']<=250
        return {'roundsPerParent':39,'logicalCapturesPerParent':4680,'actualCaptureAttemptsPerParent':captures,
                'maximumStartLatenessMs':max(late),
                'maximumPostQueryBoundaryLatenessMs':max(b.get('postQueryBoundaryLatenessMs',0) for b in idle_rows),
                'maximumBeforeCloseObserverCallMs':max(b.get('beforeCloseObserverElapsedMs',0) for b in idle_rows),
                'scope':'Idle capture/pre-query workload phase control. Post-query overhead recorded separately; no identical full-cycle duration or game workload equivalence.'}

    case('every-idle-capture-and-boundary-replays-frozen-active-schedule',schedule)

    def timeline_and_trends():
        summaries=[]
        for arm in arms:
            data=read(arm['timeline'])
            for p,h in (data['hashes']|data['artifactHashes']).items():bind(Path(p),h)
            assert data['status']=='PASS' and data['coverage']=='COMPLETE_SAMPLED_WINDOW'
            assert data['completion']=='EXPLICIT_STOP'
            assert not any(data[k] for k in ['unavailableSamples','skippedSlots','lateSamples','overlongSamples','identityFailures','changedInputs'])
            assert (data['rootPid'],data['rootBirth'])==(arm['rootPid'],arm['rootBirth'])
            assert data['sampledTreeRssPeak']['bytes']<=1536*1048576
            cycles=read(Path(arm['raw'])/'cycles.json');series={}
            events=[json.loads(line) for line in Path(arm['timeline']).with_name('samples.jsonl').read_text(encoding='utf8').splitlines()]
            assert len(events)==data['completeSamples'] and len(events)>100
            assert [e['slot'] for e in events]==list(range(len(events)))
            assert all(e['kind']=='regular' for e in events[:-1]) and events[-1]['kind']=='final'
            snapshots=[e['sample']['observation'] for e in events]
            retired={(p['pid'],p['birthFileTime100ns']):int(c['afterCloseTree']['afterUnixNs']) for c in cycles for p in c['beforeCloseTree']['processes'] if p['name'].lower() in ['game-runtime.exe','ui-runtime-v2.exe']}
            assert len(retired)==(78 if arm['arm']=='active' else 0)
            peaks={}
            for event,snapshot in zip(events,snapshots):
                assert snapshot['version']=='owned-process-native-snapshot/1' and snapshot['status']=='MEASURED'
                assert (snapshot['rootPid'],snapshot['rootBirth'])==(arm['rootPid'],arm['rootBirth'])
                assert event['endedNs']-event['startedNs']<=100_000_000
                if event['kind']=='regular':assert 0<=event['startedNs']-event['dueNs']<=100_000_000
                for metric in ['rssBytes','privateBytes']:assert snapshot[metric]==sum(p[metric] for p in snapshot['processes'])
                for p in snapshot['processes']:
                    assert p['pid']!=data['observerPid']
                    key=(p['pid'],p['birthFileTime100ns'])
                    if key in retired:assert int(snapshot['beforeUnixNs'])<=retired[key]
                    peaks[key]=max(peaks.get(key,0),p['rssBytes'])
            assert data['sampledTreeRssPeak']['bytes']==max(s['rssBytes'] for s in snapshots)
            assert data['sampledTreePrivateCommitPeak']['bytes']==max(s['privateBytes'] for s in snapshots)
            assert len(peaks)==len(data['processes'])
            assert all(peaks[(p['pid'],p['birth'])]==p['sampledRssPeakBytes'] for p in data['processes'])
            assert int(snapshots[0]['afterUnixNs'])<int(cycles[0]['beforeCloseTree']['beforeUnixNs'])
            assert int(snapshots[-1]['beforeUnixNs'])>int(cycles[-1]['afterCloseTree']['afterUnixNs'])
            assert not any(p['name'].lower() in ['game-runtime.exe','ui-runtime-v2.exe','studio-host-clock.exe'] for p in snapshots[-1]['processes'])
            for dpi in [1,1.5,2]:
                selected=[c for c in cycles[9:] if c['liveTransitionDpi']==dpi]
                assert len(selected)==10
                for label,group,field in [('rss','afterCloseTree','rssBytes'),('privateCommit','afterCloseTree','privateBytes'),
                                          ('mainHeapUsed','afterCloseMain','heapUsed'),('mainHeapCapacity','afterCloseMain','heapTotal')]:
                    series[f'dpi:{dpi}:{label}']=memory.trend([{'cycle':c['cycle'],'value':c[group][field]/1048576} for c in selected])
                owners={(p['pid'],p['birthFileTime100ns']) for c in selected for p in c['afterCloseTree']['processes']}
                for owner in sorted(owners):
                    for field in ['rssBytes','privateBytes']:
                        points=[{'cycle':c['cycle'],'value':p[field]/1048576} for c in selected for p in c['afterCloseTree']['processes'] if (p['pid'],p['birthFileTime100ns'])==owner]
                        series[f'dpi:{dpi}:process:{owner[0]}:{owner[1]}:{field}']={**memory.trend(points),'missingCycles':[c['cycle'] for c in selected if c['cycle'] not in [p['cycle'] for p in points]]}
            path=out/(arm['arm']+'-trends.json')
            path.write_text(json.dumps(series,indent=2)+'\n',encoding='utf8');bind(path)
            summaries.append({'arm':arm['arm'],'samples':data['completeSamples'],'peakMiB':data['sampledTreeRssPeak']['bytes']/1048576,'trends':str(path)})
        return {'arms':summaries,'calibration':'PENDING_THREE_PAIRS_AND_FROZEN_TOLERANCE','qualification':'NOT_RUN',
                'interpretation':'Report all same-DPI samples and individual PID/birth cohorts. Never subtract idle memory or call an observed active slope an acceptable allowance.'}

    case('sampled-lifecycle-windows-and-all-unqualified-trend-series',timeline_and_trends)
    report={'identity':'r16-memory-trend-calibration-evidence/1','status':'PASS' if all(c['status']=='PASS' for c in cases) else 'FAIL',
            'cases':cases,'qualification':'NOT_RUN','hashes':hashes}
    (out/'result.json').write_text(json.dumps(report,indent=2)+'\n',encoding='utf8')
    print(json.dumps({'output':str(out/'result.json'),'status':report['status'],'cases':[{'id':c['id'],'status':c['status'],'error':c.get('error')} for c in cases],'bindings':len(hashes)}))
    return int(report['status']=='FAIL')


if __name__=='__main__':
    raise SystemExit(main())
