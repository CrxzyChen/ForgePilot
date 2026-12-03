"""Bind the failed serial experiment and complete independent-stream ABBA."""
import datetime
import hashlib
import json
import pathlib
import tempfile

root=pathlib.Path.cwd();base=root/'artifacts/engine-product/N08';hashes={};memo={}
def read(path):return json.loads(pathlib.Path(path).read_text(encoding='utf-8-sig'))
def bind(path,expected=None):
    path=pathlib.Path(path).resolve();before=path.stat();key=(str(path),before.st_size,before.st_mtime_ns)
    if key not in memo:
        with path.open('rb') as stream:memo[key]=hashlib.file_digest(stream,'sha256').hexdigest()
        after=path.stat();assert(before.st_size,before.st_mtime_ns)==(after.st_size,after.st_mtime_ns)
    assert expected is None or memo[key]==expected,(str(path),expected,memo[key])
    hashes[str(path)]=memo[key];return path
def bound(path):
    r=read(bind(path))
    for group in ('hashes','sourceHashes','artifactHashes','projectHashes'):
        for name,digest in r.get(group,{}).items():bind(name,digest)
    return r
def gate(path):
    r=bound(path);assert r['identity']=='engine-product-development/1' and r['status']=='PASS'
    assert len(r['cases'])==1 and r['cases'][0]['status']=='PASS' and not r['failures'] and not r['skips'] and not r['changedInputs']
    return r

previous=base/'gl-state-queries-progress-7vvi4km9/result.json'
receipt=read(bind(base/'gl-state-queries-final-verification.json'));bind(previous,receipt['hashes'][str(previous)]);bound(previous)
contracts=[]
for name in ('N08-SCREENSHOT-OBSERVER-CONTROL','N08-SCREENSHOT-OBSERVER-INDEPENDENT','N08-SCREENSHOT-OBSERVER-ANALYSIS'):
    path=root/'docs/development/contracts'/f'{name}.json';c=bound(path)
    if isinstance(c['sources'],list):
        for row in c['sources']:bind(row['path'],row['sha256'])
    else:
        for source,digest in c['sources'].items():bind(source,digest)
    contracts.append(str(path))
captures=[]
for index,(run,folder_name) in enumerate([('run-mhab1S','capture-uErCxx'),('run-0EDUtG','capture-v8WO7u'),('run-TdKmXX','capture-XuZ5o9'),('run-ZQLZ22','capture-dQLtBt')]):
    path=root/'artifacts/engine-functional/N08/screenshot-observer-independent'/run/'result.json';g=gate(path)
    folder=pathlib.Path(g['cases'][0]['details']['raw']).parent;assert folder.name==folder_name
    raw=bound(folder/'result.json');analysis=bound(folder/'screenshot-observer-analysis.json');seal=bound(folder/'browser-task-result.json')
    assert raw['status']=='PASS' and raw['retirement']==dict(checked=13,alive=[])
    assert raw['exit']==dict(code=0,signal=None) and not raw.get('forcedCleanup')
    assert len(raw['inputs'])==len(raw['inputRendererTimes'])==20
    assert raw['webglContext']['preserveDrawingBuffer'] and not raw['webglContext']['desynchronized']
    assert raw['inputSummary']['budget']=='NOT_APPLICABLE' and 'p95UpperBoundMs' not in raw['inputSummary']
    assert len(analysis['negativeControls'])==9 and analysis['run']==index
    assert analysis['mode']==['capture','quiet','quiet','capture'][index]
    assert analysis['captures']==(40 if index in (0,3) else 0)
    assert seal['status']=='SEALED' and not seal['dataLossOccurred'] and seal['bytes']<=33554432
    captures.append(dict(gate=str(path),raw=str(folder/'result.json'),analysis=str(folder/'screenshot-observer-analysis.json'),
                         mode=analysis['mode'],run=index,traceBytes=seal['bytes'],completeFrames=analysis['completeFrames'],
                         inputLatenessMs=analysis['inputLatenessMs'],captures=analysis['captures']))
comparison_path=pathlib.Path(captures[0]['analysis']).parent/'screenshot-observer-abba.json'
comparison=bound(comparison_path)
assert comparison['status']=='FOUR_VALID_WINDOWS_EXPLORATORY_COMPARISON'
assert comparison['analyses']==[c['analysis'] for c in captures]
metrics=comparison['metrics']
assert all(v<0 for v in metrics['fenceGetErrorMsPerSecond']['pairQuietMinusCapture'])
assert all(v<0 for v in metrics['fenceRasterOverlapMsPerSecond']['pairQuietMinusCapture'])
assert metrics['completeFramesPerSecond']['pairQuietMinusCapture'][0]<0<metrics['completeFramesPerSecond']['pairQuietMinusCapture'][1]
failure_path=root/'artifacts/engine-functional/N08/screenshot-observer-control/run-AsPWQr/result.json'
failure=bound(failure_path);assert failure['status']=='FAIL' and failure['failures'] and len(failure['cases'])==1
failed=base/'input-capture-page-prepared-XGfMjn/capture-a0keCf'
raw_failure=bound(failed/'result.json');assert 'OBSERVER_INPUT_CADENCE_MISSED' in raw_failure['error']
assert len(raw_failure['inputs'])==6 and raw_failure['inputs'][-1]['latenessMs']>35
retirement=bound(failed/'failed-capture-retirement.json');bind(failed/'result.json',retirement['rawSha256'])
assert retirement['checked']==13 and not retirement['alive'] and retirement['cleanupExit']==dict(code=0,signal=None)
assert retirement['remainingOriginalOrder']=='NOT_RUN_AFTER_FIRST_REQUIRED_WINDOW_FAILED'
for path in failed.iterdir():
    if path.is_file():bind(path)
for name in ('screenshot-observer-lint','screenshot-observer-independent-lint'):
    assert (base/f'{name}.log').read_text(encoding='utf-8-sig').strip()==''
for path in base.glob('screenshot-observer-*.log'):
    if not any(word in path.name for word in ('record','planning','sync','final-verification')):bind(path)
bind(__file__)
record=dict(identity='n08-screenshot-observer-control-progress/1',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
    status='COMPLETE_ABBA_OBSERVER_INTERFERENCE_EVIDENCE_NOT_PRODUCTION_SPEEDUP',qualification='NOT_RUN',productionChanged=False,
    previous=str(previous),contracts=contracts,captures=captures,comparison=str(comparison_path),metrics=metrics,
    failure=dict(gate=str(failure_path),raw=str(failed/'result.json'),retirement=retirement,
                 reason='Serialinput/capturestream delayed sixthinput36.3386ms,violated35ms bound. OriginalABBA stopped; separateindependentstreamrevision preservedalltime/countlimits.'),
    controls=dict(analysisNegative=36,actualOrderedInputs=80,capturePngsInsideTrace=80,postTraceFinalPixels=4,normalOwnedRetirements=52,failedOwnedRetirements=13),
    findings=['Bothpairs showlessfencegetError walltime andlessRasterWorker overlap withoutcapturePage. NormalizedgetError41.7685capture vs25.9585quiet ms/sec; normalizedRaster19.9039vs5.7313ms/sec.',
      'Percompleteframe getError1.20997capture vs0.58428quiet ms also decreases inbothpairs; still only2windows/condition andvariableactualwork.',
      'Frame-throughput pairdirections disagree: capture44.47/26.24 vsquiet43.73/46.17frames/sec. No universal FPSspeedup claim; allmeasurednative totals also have mixedpairdirections.',
      'Actualinputlateness max25.44/21.81/28.98/21.64ms satisfiesunchanged35ms limit. Same125ms plannedcadence does not meanidenticalactualeventtiming.',
      'Screenshotobservation amplifies partofwaiting; substantialquietwaiting remains. Thesevalues cannotbesubtracted from120inputP95.'],
    nextAction='Implement a separate bounded ordinary120pixel observer which waits for identity-matched inputcommit and framepublication before the first capturePage. Keep original input-start clock, all120 actualpixels, stale/failure/deadline/retirement checks; do not treat the observer refinement as a production renderer speedup.',
    limitations=['20input/conditiondiagnostic is separate fromfull120latencyacceptance; quietmode hasno in-trace visibleinputlatencymeasurement.',
      'GPUhandler walltime is CPU-sideservice overlap, nothardwareGPU orunique-requestcausality. GC/Blink uncollected andmissingCPUclocksexplicit.',
      'Fourfreshwindows cannotestablish statisticalqualification or explainallvariance; bothpairdirections andframecounts retained.',
      'No productionchange, noflickerpolicychange, full16.7msframe/multi-device/physicalscanout/60minute acceptance.'],hashes=hashes)
out=pathlib.Path(tempfile.mkdtemp(prefix='screenshot-observer-control-progress-',dir=base))/'result.json'
with out.open('x',encoding='utf-8') as stream:json.dump(record,stream,ensure_ascii=False,indent=2);stream.write('\n')
plan_path=root/'docs/development/ENGINE-PLAN.json';plan=read(plan_path)
task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('完成截图观察开销ABBA对照：四个新普通窗口按截图/静默/静默/截图运行，各20有序输入、125ms计划间隔；截图组各40次capturePage，静默组计时内0次，末尾均实际PNG校验。原串行观察器第6输入晚36.3386ms触发35ms保护，保留失败与13进程退出并停止原ABBA；新独立输入/截图流版本不放宽任何时间/数量门槛，四轮实际最大晚到25.44/21.81/28.98/21.64ms。36分析负控、80有序输入/80计时内PNG/4末尾PNG及52正常进程退出通过。两对均显示静默时栅栏后getError和RasterWorker重叠更少：每秒均值41.7685→25.9585ms及19.9039→5.7313ms；每完整帧getError1.20997→0.58428ms。帧率配对方向不一致，保留44.47/43.73/46.17/26.24完整帧每秒，不能宣布普遍帧率或生产优化。仅证明测量截图会放大部分等待，不从输入P95扣除该差值；生产与防闪烁策略不变。')
task['implementation']['remaining'][0]='截图/静默ABBA证据显示capturePage会放大部分栅栏后命令等待，但静默等待仍存在，帧率/全部原生耗时配对方向不一致。下一步新增独立普通120输入测量观察器，在身份一致的输入提交及画面发布后才进行首次capturePage，保留原始输入计时起点、120实际PNG、过期身份/超时/错误/退出所有断言；这是降低观察干扰，不是生产加速或减免预算。再以减少干扰后的分段数据决定真实瓶颈优化。保持NativeUI2、preserveDrawingBuffer:true/desynchronized:false、RAF-only、0/4ms两次准备与全部准入；普通输入重复/16.7ms整帧/全宿主/60分钟/设备资格未完成。'
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps(dict(path=str(out),bindings=len(hashes),status=record['status'])))
