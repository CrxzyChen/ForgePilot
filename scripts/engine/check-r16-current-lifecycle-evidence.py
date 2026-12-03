"""Audit completed mixed lifecycle evidence without turning RSS failure into PASS."""
import hashlib
import json
from pathlib import Path
import sys
import tempfile
from PIL import Image

base=Path('artifacts/engine-functional/r16-current-lifecycle-evidence')
base.mkdir(parents=True,exist_ok=True)
out=Path(tempfile.mkdtemp(prefix='run-',dir=base)).resolve()
gate_path=Path(sys.argv[1]);gate=json.loads(gate_path.read_text())
root=Path(gate['cases'][0]['details']['receipt']).parent
inputs=[Path(__file__),gate_path];cases=[]
def read(p):return json.loads(Path(p).read_text(encoding='utf8'))
def sha(p):return hashlib.sha256(Path(p).read_bytes()).hexdigest()
def check(name,fn):
    try:cases.append({'id':name,'status':'PASS','details':fn()})
    except Exception as e:cases.append({'id':name,'status':'FAIL','error':repr(e)})
cycles=read(root/'cycles.json');growth=[]
def closure():
    assert not gate['changedInputs'] and not gate['skips']
    assert gate['cases'][0]['status']=='PASS'
    for p,h in (gate['hashes']|gate['artifactHashes']).items():assert sha(p)==h,p
    contract=read('docs/testing/R16-UI-AUDIO-CYCLE-MEASUREMENT.json');assert contract['identity']=='r16-ui-audio-cycle-measurement/3'
    result=read(root/'workbench-result.json');assert result['status']=='PASS' and result['cycles']==6 and not result['errors']
    return {'source':'Current product and fresh ordinary Workbench build bound to current source and applicable immutable historical baselines','cycles':6,'qualification':'NOT_INFERRED'}
check('current-source-build-contract-and-raw-closure',closure)
def workload():
    assert len(cycles)==6;tokens=set()
    for i,c in enumerate(cycles):
        assert c['cycle']==i and c['token'] not in tokens;tokens.add(c['token'])
        assert c['completedFrames']==len(c['frames'])==120 and c['committedTicks']>=120
        assert c['lastTick']-c['firstTick']==c['committedTicks']
        assert len({f['captureSha256'] for f in c['frames']})==120
        for n,f in enumerate(c['frames']):
            dpi=[1,1.5,2][(i+(n>=60))%3]
            assert f['frame']==n and f['dpi']==dpi and f['physical']==[200*dpi,24*dpi]
            assert f['captures'][-1]['sha256']==f['captureSha256']
            assert 1<=len(f['captures'])<=20
        assert c['audioReady']['starts']==(i+1)*32 and c['audioReady']['decodes']==(i+1)*4 and c['audioReady']['liveCursors']==32
        assert c['audioClosed']['liveCursors']==0 and c['audioClosed']['contexts']==[]
        assert c['audioClosed']['starts']==c['audioClosed']['stops']==(i+1)*32
        assert c['retiredObserver']=={'width':0,'height':0}
        assert not [f for f in c['closedFonts'] if f['family'].startswith('NativeUiPinned')]
    return {'distinctCaptures':720,'committedTicks':sum(c['committedTicks'] for c in cycles),'pairedAudioSources':192,'distinctTokens':6}
check('six-full-original-workload-and-lifetime-cycles',workload)
def observations():
    raw=read(root/'process-observations.json');assert len(raw)==13
    by_label={o['label']:json.loads(o['attempts'][-1]['stdout']) for o in raw}
    identity=None;attempts=0
    for o in raw:
        a=o['attempts'];assert 1<=len(a)<=3 and all(t['error'] for t in a[:-1]) and not a[-1]['error'];attempts+=len(a)
        t=json.loads(a[-1]['stdout']);assert t['status']=='MEASURED' and t['version']=='owned-process-tree/2'
        own=(t['rootPid'],t['rootBirth']);identity=identity or own;assert own==identity
        nodes={p['pid']:p for p in t['processes']}
        assert t['rssBytes']==sum(p['rssBytes'] for p in nodes.values())
        assert t['privateBytes']==sum(p['privateBytes'] for p in nodes.values())
        for p in nodes.values():
            assert p['snapshotBirth']==p['birthFileTime100ns']
            if p['pid']!=t['rootPid']:assert int(p['birthFileTime100ns'])>=int(nodes[p['parent']]['birthFileTime100ns'])
    for c in cycles:
        assert c['beforeCloseTree']==by_label['before-close-'+str(c['cycle'])]
        assert c['afterCloseTree']==by_label['after-close-'+str(c['cycle'])]
        assert len([p for p in c['beforeCloseTree']['processes'] if p['name'] in ['game-runtime.exe','ui-runtime-v2.exe']])==2
        assert not [p for p in c['afterCloseTree']['processes'] if p['name'] in ['game-runtime.exe','ui-runtime-v2.exe']]
    return {'boundaries':13,'attempts':attempts,'parent':identity}
check('every-raw-process-observation-identity-accounting-and-native-retirement',observations)
def static_pairs():
    for i,dpi in enumerate([1.5,2,1]):
        p=root/f'capture-pair-{dpi}-geometry.json';inputs.append(p);g=read(p)
        assert g['cycle']==i and g['before']==g['after'] and g['zoom']==dpi and g['before']['dpi']==dpi
        assert g['pausedTick']==cycles[i]['lastTick']
        with Image.open(root/f'capture-pair-{dpi}-cdp.png') as a,Image.open(root/f'capture-pair-{dpi}-electron.png') as b:
            assert a.size==b.size==(200*dpi,24*dpi) and a.convert('RGBA').tobytes()==b.convert('RGBA').tobytes()
    return {'DPR':[1,1.5,2],'geometry':'Both PNGs and before/after geometry saved before exact assertion; geometry JSON additionally bound by this audit.'}
check('settled-static-capture-pairs-exact-for-all-three-DPR',static_pairs)
def budgets():
    warm=cycles[0]['afterCloseTree']['rssBytes']
    growth.extend((c['afterCloseTree']['rssBytes']-warm)/1048576 for c in cycles)
    memory_pass=all(g<=32 for g in growth);close_pass=all(c['closeMs']<=2000 for c in cycles)
    assert gate['cases'][1]['status']==('PASS' if memory_pass and close_pass else 'FAIL')
    assert gate['status']==('PASS' if memory_pass and close_pass else 'FAIL')
    return {'memoryBudget':'PASS' if memory_pass else 'FAIL','closeBudget':'PASS' if close_pass else 'FAIL',
            'maximumGrowthMiB':max(growth),'lastGrowthMiB':growth[-1],'over32MiBCycles':sum(g>32 for g in growth),'maximumCloseMs':max(c['closeMs'] for c in cycles)}
check('independent-original-first-warm-budget-verdict-preserved',budgets)
def heap_state():
    states=read(root/'heap-states.json');assert len(states)==13
    assert states[0]['label']=='initial'
    for i,c in enumerate(cycles):
        assert states[2*i+1]==c['liveHeap'] and states[2*i+2]==c['closedHeap']
        assert c['liveHeap']['label']==f'cycle-{i}-live' and c['closedHeap']['label']==f'cycle-{i}-closed'
    prior=0
    for row in states:
        assert prior<row['before']<=row['heapCompleted']<=row['completed'];prior=row['completed']
        assert set(row['heap'])=={'usedSize','totalSize','embedderHeapUsedSize','backingStorageSize'}
        assert all(isinstance(v,(int,float)) and v>=0 for v in row['heap'].values())
        assert row['heap']['usedSize']<=row['heap']['totalSize']
        assert all(isinstance(row['dom'][key],int) and row['dom'][key]>=0 for key in ['documents','nodes','jsEventListeners'])
    fields=['usedSize','totalSize','embedderHeapUsedSize','backingStorageSize']
    warm=cycles[0]['closedHeap'];rows=[]
    for c in cycles:
        types={p['pid']:p['type'] for p in c['afterClose']}
        before_types={p['pid']:p['type'] for p in cycles[0]['afterClose']}
        first={p['pid']:p for p in cycles[0]['afterCloseTree']['processes']}
        current={p['pid']:p for p in c['afterCloseTree']['processes']}
        processes=[]
        for process in c['afterCloseTree']['processes']:
            if process['pid'] not in first:
                processes.append({'pid':process['pid'],'type':types.get(process['pid'],'unclassified'),
                    'name':process['name'],'presence':'new-since-first-warm',
                    'rssGrowthMiB':process['rssBytes']/1048576,'privateGrowthMiB':process['privateBytes']/1048576})
                continue
            baseline=first[process['pid']]
            assert baseline['birthFileTime100ns']==process['birthFileTime100ns']
            assert types.get(process['pid'])==before_types.get(process['pid'])
            processes.append({'pid':process['pid'],'type':types.get(process['pid'],'unclassified'),
                'name':process['name'],'presence':'surviving',
                'rssGrowthMiB':(process['rssBytes']-baseline['rssBytes'])/1048576,
                'privateGrowthMiB':(process['privateBytes']-baseline['privateBytes'])/1048576})
        for pid,process in first.items():
            if pid in current:continue
            processes.append({'pid':pid,'type':before_types.get(pid,'unclassified'),
                'name':process['name'],'presence':'retired-since-first-warm',
                'rssGrowthMiB':-process['rssBytes']/1048576,'privateGrowthMiB':-process['privateBytes']/1048576})
        assert sum(p['rssGrowthMiB'] for p in processes)==growth[c['cycle']]
        assert sum(p['privateGrowthMiB'] for p in processes)==(c['afterCloseTree']['privateBytes']-cycles[0]['afterCloseTree']['privateBytes'])/1048576
        assert len([p for p in processes if p['type']=='Tab'])==1
        rows.append({'cycle':c['cycle'],'closedHeapMiB':{key:c['closedHeap']['heap'][key]/1048576 for key in fields},
            'closedHeapGrowthMiB':{key:(c['closedHeap']['heap'][key]-warm['heap'][key])/1048576 for key in fields},
            'closedMinusLiveHeapMiB':{key:(c['closedHeap']['heap'][key]-c['liveHeap']['heap'][key])/1048576 for key in fields},
            'dom':c['closedHeap']['dom'],'domGrowth':{key:c['closedHeap']['dom'][key]-warm['dom'][key] for key in warm['dom']},
            'coarseHeap':c['rendererHeap'],'processes':processes,'processTreeGrowthMiB':growth[c['cycle']]})
    probe=(root/'probe.mjs').read_text(encoding='utf8')
    assert "sendCommand('Runtime.getHeapUsage')" in probe and "sendCommand('Memory.getDOMCounters')" in probe
    for name in ['HeapProfiler.collectGarbage','HeapProfiler.takeHeapSnapshot','Memory.prepareForLeakDetection','Memory.getDOMCountersForLeakDetection','Memory.forciblyPurgeJavaScriptMemory','Memory.simulatePressureNotification','Tracing.start','HeapProfiler.startSampling']:
        assert name not in probe
    analysis={'identity':'r16-studio-heap-state-analysis/1','status':'ANALYZED','qualification':'NOT_RUN','rows':rows,
      'scope':'Sequential unforced counters; used sizes may include unreachable objects pending normal GC. Isolate-wide numbers are not per-context retained ownership, native RSS or proof of a leak. Detailed heap sampling and forced GC were not invoked. Original first-closed RSS samples and verdict are unchanged.'}
    path=out/'analysis.json';path.write_text(json.dumps(analysis,indent=2),encoding='utf8');inputs.append(path)
    return {'boundaries':13,'rows':rows,'analysis':str(path),'coarseDistinctValues':len({json.dumps(c['rendererHeap'],sort_keys=True) for c in cycles})}
check('precise-unforced-heap-dom-boundaries-and-process-attribution',heap_state)

def focus_and_failure():
    clicks=read(root/'clicks.json');assert len(clicks)==18
    assert all(c['focused'] is True and isinstance(c['point']['x'],int) and isinstance(c['point']['y'],int) for c in clicks)
    assert all(b['at']>a['at'] for a,b in zip(clicks,clicks[1:]))
    for i in range(6):
        assert [c['selector'] for c in clicks[i*3:i*3+3]]==['.titlebar-run button[title="运行游戏"]','.titlebar-run button[title="暂停"]','.titlebar-run button[title="停止"]']
    failed_path=Path('artifacts/engine-functional/R16/studio-heap-state-repetition-1/run-2BORYS/result.json')
    failed=read(failed_path);assert failed['status']=='FAIL' and len(failed['failures'])==2 and not failed['changedInputs']
    assert 'Timed out' in failed['cases'][0]['error'] and 'ENOENT' in failed['cases'][1]['error']
    old_root=Path('artifacts/engine-functional/r16-studio-heap-state/run-3NaWZk')
    assert read(old_root/'build.json')['exit']==0
    assert read(old_root/'workbench-result.json')['cycles']==0 and len(read(old_root/'heap-states.json'))==1
    manifest_path=old_root/'preserved-initial-attempt/manifest.json';manifest=read(manifest_path)
    substitutions={Path(p).resolve():Path(v['snapshot']) for p,v in manifest.items()}
    preserved={}
    baseline_paths=[
      Path('artifacts/engine-functional/R16/ui-validation-allocation/run-G3sk3U/result.json'),
      Path('artifacts/engine-functional/R16/viewport-image-owner/run-qNuahO/result.json'),
      *map(Path,sys.argv[2:]),
    ]
    for baseline_path in baseline_paths:
        if baseline_path.name == 'manifest.json':
            manifest=read(baseline_path)
            assert isinstance(manifest,dict) and manifest
            inputs.append(baseline_path)
            for p,row in manifest.items():
                assert set(row)=={'snapshot','sha256'}
                snapshot=Path(row['snapshot']);assert sha(snapshot)==row['sha256'],str(snapshot)
                preserved[(Path(p).resolve(),row['sha256'])]=snapshot
                inputs.append(snapshot)
            continue
        baseline=read(baseline_path);assert baseline['scope']=='BASELINE' and baseline['status']=='FAIL' and not baseline['changedInputs']
        inputs.append(baseline_path)
        for p,snapshot in baseline['sourceSnapshots'].items():
            preserved[(Path(p).resolve(),baseline['hashes'][p])]=baseline_path.parent/snapshot
    for p,h in (failed['hashes']|failed['artifactHashes']).items():
        actual=substitutions.get(Path(p).resolve(),Path(p))
        if sha(actual)!=h:
            actual=preserved[(Path(p).resolve(),h)];inputs.append(actual)
        assert sha(actual)==h,str(actual)
    inputs.extend([failed_path,manifest_path,*substitutions.values()])
    return {'focusedClicks':18,'failedAttemptCycles':0,'cause':'Initial attempt did not record focus; corrected run proves delivery with focus, not a retrospective sole-cause assertion.'}
check('owned-window-focus-and-original-zero-cycle-failure-preserved',focus_and_failure)


report={'identity':'r16-current-lifecycle-evidence/1','status':'PASS' if all(c['status']=='PASS' for c in cases) else 'FAIL',
        'qualification':'NOT_RUN','scope':'Six diagnostic cycles and precise unforced heap/DOM state. Audit PASS preserves any budget failure; not thirty-cycle or full R16 qualification.',
        'cases':cases,'growthMiB':growth,'hashes':{str(p):sha(p) for p in inputs}}
(out/'result.json').write_text(json.dumps(report,indent=2),encoding='utf8')
print(json.dumps({'path':str(out/'result.json'),'status':report['status'],'cases':cases}))
sys.exit(0 if report['status']=='PASS' else 1)
