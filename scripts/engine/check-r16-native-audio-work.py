"""Validate actual ordinary Player work without inferring full qualification."""
import copy,hashlib,json,sys,tempfile,traceback
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2];bindings={}
def sha(p):
    with Path(p).open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def read(p):
    p=(ROOT/p).resolve();bindings[str(p)]=sha(p);return json.loads(p.read_text(encoding='utf8'))
def current(p):
    r=read(p);assert r['status']=='PASS' and not r.get('changedInputs') and not r.get('skips'),p
    for field in ['hashes','artifactHashes']:
        for q,h in r.get(field,{}).items():q=(ROOT/q).resolve();assert sha(q)==h,q;bindings[str(q)]=h
    return r
def meter(value,terminal=False):
    keys=['successfulSamplesLowerBound','unflushedSampleUpperBound','measuredVoicesCreated','measuredVoicesDropped','livingMeasuredVoices','nonemptyMixerBatches','mixerBatchMembers']
    assert all(isinstance(value[k],int) and value[k]>=0 for k in keys)
    assert value['unflushedSampleUpperBound']==value['livingMeasuredVoices']*1023
    assert value['measuredVoicesCreated']<=96 and value['measuredVoicesDropped']<=96
    assert value['mixerBatchMembers']<=96 and value['nonemptyMixerBatches']<=96
    if terminal:
        assert value['successfulSamplesLowerBound']>0,'NO_ACTUAL_SAMPLE_CONTRIBUTIONS'
        assert value['livingMeasuredVoices']==value['unflushedSampleUpperBound']==0,'MIXER_SOURCES_REMAIN'
        assert value['measuredVoicesCreated']==value['measuredVoicesDropped']==value['mixerBatchMembers']==96,'MEASURED_SOURCE_TOTAL_CHANGED'
        assert 3<=value['nonemptyMixerBatches']<=96
def validate_work(raw):
    rows=raw['audioWorkRows'];summary=raw['audioWorkSummary']
    assert raw['workTraceEnabled'] and summary['retired'] and not summary['overflow']
    assert 0<len(rows)==summary['records']<=summary['recordLimit']==8192
    assert 0<summary['bytes']<=summary['byteLimit']==2097152
    assert [r['sequence'] for r in rows]==list(range(len(rows))),'WORK_RECORD_SEQUENCE_GAP'
    ordinary=[r for r in rows if r['stage']=='after-audio-sync']
    assert [r['tick'] for r in ordinary]==list(range(1,raw['lastTick']+1)),'MISSING_COMMITTED_TICK_WORK'
    assert len(rows)==len(ordinary)+1 and rows[-1]['stage']=='after-audio-owner-retirement'
    snapshots=[]
    for row in rows:
        assert int(row['unixAfterNs'])>=int(row['unixBeforeNs'])
        audio=row['audio'];assert audio is not None and audio['fatal'] is None
        work=audio['work'];assert work['diagnostic'] is None
        for key,limit in [('activeOperations',1),('queuedOperations',4),('pendingPresentations',1)]:
            assert isinstance(work[key],int) and 0<=work[key]<=limit,'UNBOUNDED_NATIVE_QUEUE:'+key
        output=work['output'];assert 0<=output['voices']<=32 and 0<=output['decodes']<=4
        assert 0<=output['residentBytes']<=1536000
        meter(row['mixer']);snapshots.append(output)
    assert max(s['voices'] for s in snapshots)==32
    assert max(s['decodes'] for s in snapshots)==4 and max(s['residentBytes'] for s in snapshots)==1536000
    hot=[r for r in ordinary if 100<=r['tick']<=660]
    assert hot and all(r['audio']['work']['output']['decodes']==4 for r in hot),'HOT_DECODE_COUNT_CHANGED'
    terminal=rows[-1]['audio'];work=terminal['work']
    assert terminal['device']['status']=='closed' and work['ownerFinished'] is True
    assert work['activeOperations']==work['queuedOperations']==work['pendingPresentations']==0
    assert work['output']['voices']==work['output']['residentBytes']==0,'NATIVE_OWNERS_OR_PCM_REMAIN'
    meter(summary['mixer'],True)
    assert rows[-1]['mixer']==summary['mixer'],'TERMINAL_MIXER_NOT_STABLE_AFTER_JOIN'
    return dict(records=len(rows),bytes=summary['bytes'],actualCommittedTicks=raw['lastTick'],decodes=4,hotRepeatedDecode=0,
        sharedPcmPeakBytes=1536000,activeVoicesPeak=32,queuePeak=max(r['audio']['work']['queuedOperations'] for r in rows),
        activeOperationPeak=max(r['audio']['work']['activeOperations'] for r in rows),pendingPresentationPeak=max(r['audio']['work']['pendingPresentations'] for r in rows),
        actualMixer=summary['mixer'],newMainObserverMicros=summary['observerMicros'],retiredOwnerFinished=True,
        inputDuringPendingNativeIo='NOT_MEASURED',deviceCallbackCpu='NOT_MEASURED',qualification='NOT_RUN')
def main():
    pair_path=Path(sys.argv[1]).resolve();pair=current(pair_path);assert len(pair['groups'])==2
    out=Path(tempfile.mkdtemp(prefix='audit-',dir=pair_path.parent));cases=[];groups=[]
    def case(name,fn):
        try:details=fn();cases.append(dict(id=name,status='PASS',details=details));return details
        except Exception:cases.append(dict(id=name,status='FAIL',error=traceback.format_exc()));return None
    off,on=None,None
    for description in pair['groups']:
        name=description['name'];gate=current(description['capture']);raw=read(description['raw'])
        assert raw['status']=='CAPTURED_NOT_QUALIFIED' and raw['lastTick']>=700 and raw['playerExit']==raw['observerExit']==0
        assert raw['workTraceEnabled']==(name=='on')
        signal=current(description['signal']);clock=current(description['clocks'])
        assert len(signal['cases'])==15 and len(clock['cases'])==9 and all(c['status']=='PASS' for c in signal['cases']+clock['cases'])
        case(name+'-original15sound-and9clock-cases',lambda:dict(signal=description['signal'],clock=description['clocks'],signalCases=15,clockCases=9))
        groups.append(dict(name=name,capture=description['capture'],raw=description['raw'],signal=description['signal'],clock=description['clocks'],tick=raw['lastTick'],command=raw['command'],endpoint=raw['observerReady']))
        if name=='off':
            off=raw
            case('disabled-records-and-summary-remain-absent',lambda:dict(records=0) if not raw['audioWorkRows'] and raw['audioWorkSummary'] is None else (_ for _ in ()).throw(AssertionError('OFF_RICH_RECORDS_PRESENT')))
        else:
            on=raw;detail=case('ordinary-native-work-and-actual-source-contributions',lambda:validate_work(raw))
            def wire():
                path=Path(description['raw']).parent/'player-stderr.jsonl';rows=[];total=0
                for line in path.read_bytes().splitlines():
                    try:r=json.loads(line)
                    except (ValueError,UnicodeError):continue
                    if r.get('kind')=='r16-native-audio-work/1':rows.append(r);total+=len(line)+1
                assert rows==raw['audioWorkRows'] and total==raw['audioWorkSummary']['bytes'],'RAW_WORK_WIRE_MISMATCH'
                return dict(records=len(rows),bytes=total,raw=str(path))
            case('exact-bounded-new-work-wire-and-summary',wire)
            if detail:
                def negatives():
                    changes=[('missing-work-tick',lambda v:v['audioWorkRows'].pop(5)),
                        ('overflow-hidden',lambda v:v['audioWorkSummary'].update(overflow=True)),
                        ('unbounded-native-queue',lambda v:v['audioWorkRows'][0]['audio']['work'].update(queuedOperations=5)),
                        ('extra-hot-decode',lambda v:next(r for r in v['audioWorkRows'] if r['tick']==120)['audio']['work']['output'].update(decodes=5)),
                        ('incomplete-owner-retirement',lambda v:v['audioWorkRows'][-1]['audio']['work'].update(ownerFinished=False)),
                        ('retained-PCM',lambda v:v['audioWorkRows'][-1]['audio']['work']['output'].update(residentBytes=384000)),
                        ('silent-mixer-counter',lambda v:v['audioWorkSummary']['mixer'].update(successfulSamplesLowerBound=0)),
                        ('undropped-measured-source',lambda v:v['audioWorkSummary']['mixer'].update(measuredVoicesDropped=95)),
                        ('unflushed-sample-carry',lambda v:v['audioWorkSummary']['mixer'].update(unflushedSampleUpperBound=1))]
                    results=[]
                    for identity,change in changes:
                        value=copy.deepcopy(raw);change(value)
                        try:validate_work(value)
                        except (AssertionError,KeyError):results.append(dict(id=identity,status='PASS',scope='Offline corrupted evidence rejected; not host execution'))
                        else:raise AssertionError('NEGATIVE_ACCEPTED:'+identity)
                    return results
                case('nine-corrupted-work-evidence-rejections',negatives)
    def mode_difference():
        assert off and on
        assert off['command']+['--r16-audio-work-trace']==on['command']
        for k in ['endpoint','endpointCount','sampleRate','channels']:assert off['observerReady'][k]==on['observerReady'][k]
        assert off['inventory']['generation']==on['inventory']['generation']==1
        return dict(sameExecutable=off['command'][0],onlyNewFlagDiffers=True,scope='Original common observers stay enabled; authoritative seed/package/SDK/control scopes verified by original checks, not raw PCM bit equivalence or full performance neutrality.')
    case('same-ordinary-executable-with-only-new-work-flag-difference',mode_difference)
    bindings[str(Path(__file__).resolve())]=sha(Path(__file__).resolve())
    changed=[p for p,h in bindings.items() if sha(p)!=h];assert not changed
    failures=[c for c in cases if c['status']!='PASS'];report=dict(identity='r16-native-ordinary-audio-work-audit/1',status='FAIL' if failures else 'PASS',
        cases=cases,failures=failures,skips=[],changedInputs=[],hashes=bindings,groups=groups,qualification='NOT_RUN',rootProductChanged=False,
        scope='Actual ordinary off/on Release pair,original30sound+18clock,actual queue/sharedPCM/mixer source contributions. Native input during I/O,callbackCPU,distinct-device and full formal case remain unmeasured.',
        formalProgress='33/48;R16accepted3/6;P85-02ACTIVE;fourAudioPlanCasesNOT_RUN')
    (out/'result.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
    print(json.dumps(dict(status=report['status'],path=str(out/'result.json'),cases=[(c['id'],c['status']) for c in cases],bindings=len(bindings))))
    return 0 if report['status']=='PASS' else 1
if __name__=='__main__':raise SystemExit(main())
