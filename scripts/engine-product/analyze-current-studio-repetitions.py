"""Validate the complete preset/repetition matrix without inventing acceptance."""
from pathlib import Path
import collections,copy,hashlib,json,math,sys
def analyze(matrix,raws):
    assert matrix['status']=='NINE_CURRENT_STUDIO_ORDINARY_WINDOWS_VERIFIED'and matrix['qualification']=='NOT_RUN'
    runs=matrix['runs'];assert len(runs)==9
    expected={(i,p)for i in range(1,4)for p in ['mixed','3d','2d']}
    assert {(r['repetition'],r['preset'])for r in runs}==expected
    assert len({r['raw']for r in runs})==len({r['gate']for r in runs})==9
    groups=collections.defaultdict(list);retired=0;owners=set();attempts=0;pending=0
    for row in runs:
        assert row['status']=='PASS'and row['terminal']==dict(code=0,signal=None)
        raw=raws[row['raw']];m=raw['measurement'];preset=row['preset']
        assert raw['status']=='PASS'and raw['sourcePreserved']and raw['exit']==dict(code=0,signal=None)and not raw.get('forcedCleanup')
        assert m['profile']['preset']==preset and m['profile']['objects']=={'mixed':1198,'3d':1196,'2d':1191}[preset]
        assert m['profile']['warmup']==600 and m['profile']['measured']==3600 and m['drawCallbacks']==4200 and m['commits']>=4200
        window=m['commitWindow'];assert window['ticks']==[600,4200]and window['intervals']==3600
        elapsed=int(window['elapsedNs']);assert elapsed>0
        assert math.isfinite(window['commitsPerSecond'])and abs(window['commitsPerSecond']-3600e9/elapsed)<1e-9
        assert len(m['segments'])==6
        for i,segment in enumerate(m['segments']):
            assert segment['ticks']==[600+i*600,1200+i*600]and segment['intervals']==600
            assert abs(segment['commitsPerSecond']-600e9/int(segment['elapsedNs']))<1e-9
        assert m['drawWindow']['callbacks']==[601,4200]and m['drawWindow']['samples']==3600
        draw=raw['draws'];frames=draw['frames']
        assert draw['status']=='CAPTURED'and draw['targetFrames']==len(frames)==4200 and draw['failedDraws']==0
        assert isinstance(draw['pending'],int)and draw['pending']>=0 and draw['attempts']==4200+draw['pending']
        attempts+=draw['attempts'];pending+=draw['pending']
        selected=frames[600:4200];p95=lambda values:sorted(values)[math.ceil(len(values)*.95)-1]
        costs=[f['drawEndMs']-f['drawStartMs']for f in selected]
        cadence=[f['drawStartMs']-frames[i+599]['drawStartMs']for i,f in enumerate(selected)]
        assert all(math.isfinite(v)and v>=0 for v in costs+cadence)
        assert m['drawWindow']['callbackP95Ms']==p95(costs)
        assert m['drawWindow']['startCadenceP95Ms']==p95(cadence)and m['drawWindow']['startCadenceMaxMs']==max(cadence)
        assert len(raw['negativeControls'])==12 and len(set(raw['negativeControls']))==12
        assert raw['pause']['afterHold']==dict(tick=raw['pause']['tick'],status='paused')
        assert raw['audioClosed']['liveCursors']==0 and raw['audioClosed']['starts']==raw['audioClosed']['stops']
        census=raw['runningProcesses']['processes'];assert all(r['status']=='MEASURED'for r in census)
        identities={(r['pid'],r['birth'])for r in census};assert len(identities)==len(census)and not owners.intersection(identities);owners.update(identities)
        assert raw['retirement']==dict(checked=len(census),alive=[])and row['normalRetirements']==len(census);retired+=len(census)
        assert row['measurement']==m and row['negativeControls']==raw['negativeControls']and row['actualHardware']==raw['rendererHardware']
        hardware=raw['rendererHardware'];assert hardware['backing']==[1280,720]and hardware['dpi']==1
        assert hardware['attributes']['desynchronized']is False
        if preset!='2d':assert hardware['attributes']['preserveDrawingBuffer']is True
        payload=raw['initial']['renderSnapshot']['payload'];visible=[d for d in payload['drawables']if d['visible']]
        assert bool(payload.get('controller'))==(preset!='2d')
        assert sum(bool(d.get('animation'))for d in visible)==(128 if preset!='2d'else 0)
        groups[preset].append(dict(repetition=row['repetition'],raw=row['raw'],nativeHz=window['commitsPerSecond'],
            segmentHz=[s['commitsPerSecond']for s in m['segments']],simulationP95Ms=m['simulationP95Ms'],
            callbackP95Ms=m['drawWindow']['callbackP95Ms'],cadenceP95Ms=m['drawWindow']['startCadenceP95Ms'],
            cadenceMaxMs=m['drawWindow']['startCadenceMaxMs'],pauseRoundTripMs=raw['pause']['roundTripMs'],
            wholeWindowAttempts=draw['attempts'],wholeWindowPending=draw['pending'],wholeWindowPendingPercent=100*draw['pending']/draw['attempts'],
            visibleSpaces=dict(collections.Counter(d['space']for d in visible)),retired=len(census)))
    assert len({(r['actualHardware']['unmaskedRenderer'],r['actualHardware']['unmaskedVendor'],r['actualHardware']['api'])for r in runs})==1
    return dict(status='THREE_REPETITIONS_EACH_CURRENT_STUDIO_PRESET_COVERED',qualification='NOT_RUN',
        windows=9,drawCallbacks=37800,nativeMeasuredIntervals=32400,drawMeasuredSamples=32400,normalRetirements=retired,
        originalNegativeControlExecutions=108,presets=dict(groups),
        wholeWindowAttempts=attempts,wholeWindowPending=pending,
        limitations=['Studio1280x720DPI1only; Player,relevantDPI,fullGPU/UIraster/OSpresentationandinputcriteria remainseparate.',
            'No tolerance around60Hz added. Report observednativecadence andphase/callbackwalltime; no60FPSorfullframequalification inferred.',
            'All samples retained, no selectingfastestwindow. Pauseroundtrip singlecontrolsample perwindow,notinputP95.',
            'Pending counts cover the whole4200-success window, includingwarmup, and are notGPUexecution attribution. Cadence/P95 use only3600 postwarmup successfulcallbacks; noP95subtraction.'])
if __name__=='__main__':
    path=Path(sys.argv[1]).resolve();read=lambda p:json.loads(Path(p).read_text(encoding='utf-8-sig'))
    matrix=read(path);raws={r['raw']:read(r['raw'])for r in matrix['runs']};result=analyze(matrix,raws);controls=[]
    for name in ['missing-repetition','duplicate-preset','shared-raw','short-window','forged-rate','census-mismatch','desynchronized','promoted-qualification','pending-counter-mismatch']:
        m=copy.deepcopy(matrix);r=copy.deepcopy(raws);first=r[m['runs'][0]['raw']]
        if name=='missing-repetition':m['runs'].pop()
        if name=='duplicate-preset':m['runs'][1]['preset']='mixed'
        if name=='shared-raw':m['runs'][1]['raw']=m['runs'][0]['raw']
        if name=='short-window':first['measurement']['commitWindow']['intervals']=600
        if name=='forged-rate':first['measurement']['commitWindow']['commitsPerSecond']=120
        if name=='census-mismatch':first['retirement']['checked']-=1
        if name=='desynchronized':first['rendererHardware']['attributes']['desynchronized']=True
        if name=='promoted-qualification':m['qualification']='PASS'
        if name=='pending-counter-mismatch':first['draws']['pending']+=1
        try:analyze(m,r)
        except AssertionError:controls.append(name)
        else:raise AssertionError(name)
    result['negativeControls']=controls
    result['hashes']={str(p.resolve()):hashlib.sha256(p.read_bytes()).hexdigest()for p in [path,Path(__file__),Path('studio/electron/renderer/viewport-draw-observation.ts'),Path('docs/development/contracts/N08-CURRENT-STUDIO-REPETITIONS.json'),*[Path(p)for p in raws]]}
    output=path.parent/'analysis.json';output.write_text(json.dumps(result,indent=2)+'\n',encoding='utf-8')
    print(json.dumps({k:v for k,v in result.items()if k!='hashes'}))
