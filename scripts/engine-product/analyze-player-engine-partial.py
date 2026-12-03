"""Review completed presentation coverage while preserving missing native endpoint failure."""
import copy,hashlib,json,math,pathlib,runpy,subprocess,sys
root=pathlib.Path(__file__).resolve().parents[2];base=pathlib.Path(sys.argv[1]).resolve();out=base/'window'
read=lambda p:json.loads(pathlib.Path(p).read_text(encoding='utf8'))
sha=lambda p:hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()
failed=read(out/'result.json');assert failed['status']=='FAIL_COLLECTION_OR_VERIFICATION'and 'ledger.afterTick >= 4200'in failed['error']
for p,h in failed['hashes'].items():assert sha(p)==h,p
source=root/'scripts/engine/check-r18-player-profile-window.py';verify=runpy.run_path(str(source))['verify']
smoke=read(out/'native-window.json');events=[json.loads(l)for l in(out/'stderr.txt').read_text(encoding='utf8').splitlines()if l.startswith('{')];events=[e for e in events if e.get('kind')=='native-window-input-trace/1']
summary=verify(smoke,events);controls=[]
for kind in ['missing-pair','duplicate-present','wrong-generation','bad-raw-timestamp','truncated','missing-row']:
    altered=copy.deepcopy(events);end=next(e for e in altered if e['stage']=='window-loop-ended')['details']
    if kind=='missing-pair':end['gpuFrameTimings']['samples'].pop()
    elif kind=='duplicate-present':end['completeFrameTimings']['rows'][1]['observation']['id']=end['completeFrameTimings']['rows'][0]['observation']['id']
    elif kind=='wrong-generation':end['completeFrameTimings']['rows'][4096]['deviceGeneration']=2
    elif kind=='bad-raw-timestamp':end['gpuFrameTimings']['samples'][4199]['rawEnd']='-1'
    elif kind=='truncated':end['completeFrameTimings']['status']='TRUNCATED'
    else:end['completeFrameTimings']['rows'].pop()
    altered_smoke=copy.deepcopy(smoke);altered_smoke['gpuFrameTimings']=copy.deepcopy(end['gpuFrameTimings'])
    try:verify(altered_smoke,altered)
    except AssertionError:controls.append(kind)
    else:raise AssertionError(kind)
assert smoke['nativeUi']['dpi']==1 and smoke['nativeUi']['viewport']==[1280,720]and summary['physicalSurfaceDimensions']==[(1280,720)]
clock=root/'scripts/engine-product/check-player-commit-clock.mjs';helper=base/'review-short-clock.mjs'
helper.write_bytes(("import {readFileSync,writeFileSync} from 'node:fs';\nimport {measureCommitClock,rejectCorruptClocks} from "+json.dumps(clock.as_uri())+";\nconst [input,elapsed,output]=process.argv.slice(2),raw=JSON.parse(readFileSync(input,'utf8'));writeFileSync(output,JSON.stringify({measurement:measureCommitClock(raw,Number(elapsed)),negativeControls:rejectCorruptClocks(raw,Number(elapsed))},null,2));\n").encode())
outcome=read(out/'outcome.json');assert outcome['exitCode']==0 and outcome['timedOut']is False
short=out/'short-clock-review.json';run=subprocess.run(['node',str(helper),str(out/'native-window.json'),str(outcome['elapsedSeconds']*1000),str(short)],cwd=root,capture_output=True,text=True,encoding='utf8',creationflags=subprocess.CREATE_NO_WINDOW)
assert run.returncode==0,run.stderr;review=read(short);assert len(review['negativeControls'])==14
def stats(v):
    v=sorted(v);return dict(samples=len(v),p50=v[math.ceil(len(v)*.5)-1],p95=v[math.ceil(len(v)*.95)-1],maximum=v[-1])
presents=[e for e in events if e['stage']=='present-submitted'];assert all(a['atMicros']<=b['atMicros']for a,b in zip(presents,presents[1:]))
cpu=smoke['completeFrameTimings']['rows'][600:4200];gpu=smoke['gpuFrameTimings']['samples'][600:4200]
metrics=dict(cpuAccumulatedCallbackMs=stats([r['hostCompletePresentationMs']for r in cpu]),gpuRenderPassMs=stats([r['renderPassMs']for r in gpu]),presentSubmissionCadenceMs=stats([(presents[i]['atMicros']-presents[i-1]['atMicros'])/1000 for i in range(600,4200)]))
ledger=smoke['commitLedger'];assert ledger['afterTick']==3223 and ledger['afterTick']<4200
times={r['tick']:int(r['completedAtNs'])for r in ledger['commits']};partial=dict(firstTick=600,lastTick=ledger['afterTick'],intervals=ledger['afterTick']-600,commitsPerSecond=(ledger['afterTick']-600)*1e9/(times[ledger['afterTick']]-times[600]))
import psutil
identity=read(out/'started.json');retired=not psutil.pid_exists(identity['pid'])or psutil.Process(identity['pid']).create_time()!=identity['birth'];assert retired
paths=[pathlib.Path(__file__).resolve(),source,clock,helper,short,out/'result.json',out/'stdout.txt',out/'stderr.txt',out/'native-window.json',out/'started.json',out/'outcome.json']
result=dict(identity='n08-player-engine-partial-review/1',status='PRESENTATION_COHORT_VALID_NATIVE4200_ENDPOINT_MISSING_ORIGINAL_FAILURE_RETAINED',qualification='NOT_RUN',coverage=summary,metrics=metrics,availableNativeWindow=partial,missingNativeCommits=4200-ledger['afterTick'],shortClock=review,negativeControls=controls,processRetired=retired,limitations=['4200successfulpresentations are not4200simulationticks;native600..4200 requirement remainsFAILED.','CPUcallbacksum,GPUrenderpasstimestamps andpresent-submissioncadence aredistinct;no physicaldisplay/fullframe/inputqualification.','Shortclock validator confirms timestampintegrity foravailableledger;it doesnot replace the missing fullwindow.'],hashes={str(p.resolve()):sha(p)for p in paths})
path=out/'partial-review.json';assert not path.exists();path.write_bytes((json.dumps(result,indent=2)+'\n').encode());print(json.dumps(dict(path=str(path),metrics=metrics,availableNativeWindow=partial,missingNativeCommits=result['missingNativeCommits'],negativeControls=controls)))
