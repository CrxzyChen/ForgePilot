"""Bind exact native-call attribution and the unpromoted preflight experiment."""
from pathlib import Path
import shutil
exec(compile(Path('scripts/engine-product/record-screenshot-observer-control.py').read_text(encoding='utf-8').split('previous=base/')[0], 'record-screenshot-observer-control.py', 'exec'))
aliases={};original_bind=bind
def alias(path,snapshot,digest):
    original_bind(snapshot,digest);aliases[(str(Path(path).resolve()),digest)]=str(Path(snapshot).resolve())
archive=Path(tempfile.mkdtemp(prefix='certificate-submit-plan-before-',dir=base))
for prefix in ['docs/development','public/engine-product/docs/development']:
    for name in ['ENGINE-DEVELOPMENT.md','ENGINE-CHECKLIST.md','ENGINE-BASELINE.md','ENGINE-BASELINE.json','ENGINE-PLAN.json','RESET-RECORD.md']:
        p=root/prefix/name;s=archive/prefix/name;s.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(p,s)
        alias(p,s,hashlib.sha256(s.read_bytes()).hexdigest())
correctionpath=base/'certificate-preflight-anchor-correction.json'
correction=read(correctionpath)
for row in correction['sources']:alias(row['path'],row['snapshot'],row['sha256'])
def bind(path,expected=None):
    return original_bind(aliases.get((str(Path(path).resolve()),expected),path),expected)
previouspath=base/'bounds-joint-reuse-final-verification.json';previous=bound(previouspath)
assert previous['status']=='FIXED_STORAGE_JOINT_BOUNDS_REUSE_PROMOTED_ORDINARY_VERIFIED'
contracts=[]
for name in ['N08-CERTIFICATE-SUBMIT-STAGES','N08-CERTIFICATE-ADMISSION-STAGES','N08-CERTIFICATE-PREFLIGHT-ORDER','N08-CERTIFICATE-PREFLIGHT-DEFAULT']:
    p=root/'docs/development/contracts'/(name+'.json');c=bound(p);contracts.append(str(p))
    for row in c.get('sources',[]):original_bind(row['path'],row['sha256']);bind(row['snapshot'],row['sha256'])
bound(correctionpath);bound(base/'certificate-preflight-anchor-failure.json')
bind(correction['correction']['path'],correction['correction']['sha256'])
captures=[]
for stage,run,folder,count in [
    ('certificate-submit-stages','run-LiMscp','studio-engine-profile-prepared-jVOUbN/capture-UuIFRB',52),
    ('certificate-admission-stages','run-Dw1Sbo','studio-engine-profile-prepared-DUThV9/capture-nEJD6J',51)]:
    gp=root/'artifacts/engine-functional/N08'/stage/run/'result.json';gate(gp)
    folder=base/folder;raw=bound(folder/'result.json');seal=bound(folder/'cadence-passive-result.json')
    assert raw['status']=='PASS'and raw['exit']==dict(code=0,signal=None)and not raw.get('forcedCleanup')
    assert raw['retirement']==dict(checked=13,alive=[])and len(raw['runningProcesses']['processes'])==13
    assert raw['measurement']['drawCallbacks']==4200 and len(raw['negativeControls'])==12
    assert raw['rendererHardware']['attributes']['preserveDrawingBuffer']and not raw['rendererHardware']['attributes']['desynchronized']
    assert seal['scalar']['frames']==256 and seal['scalar']['overflow']==0 and seal['browserTrace']==seal['gpuQueries']=='NOT_ENABLED'
    parent=bound(folder/'animation-submit-stages-analysis.json');certificate=bound(folder/'certificate-submit-stages-analysis.json')
    assert len(parent['samples'])==len(certificate['samples'])==count and not parent['unpartitionedFences']
    assert len(parent['negativeControls'])==8 and len(certificate['negativeControls'])==7
    assert [s['fence']for s in parent['samples']]==[s['fence']for s in certificate['samples']]
    assert all(abs(sum(s['durations'].values())-s['totalMs'])<.000001 for s in certificate['samples'])
    captures.append(dict(gate=str(gp),raw=str(folder/'result.json'),analysis=str(folder/'certificate-submit-stages-analysis.json'),
        sampledSubmissions=count,certificate=certificate['metrics'],certificateTotal=certificate['total'],
        parentTotal=parent['total'],parentMetrics=parent['metrics'],measurement=raw['measurement']))
admissionpath=base/'studio-engine-profile-prepared-DUThV9/capture-nEJD6J/certificate-admission-stages-analysis.json'
admission=bound(admissionpath)
assert len(admission['samples'])==51 and len(admission['negativeControls'])==6
query=admission['metrics']['activity-query']['meanMs'];ranges=admission['metrics']['range-admission']['meanMs']
assert query>.6 and ranges<.02
failurepath=root/'artifacts/engine-functional/N08/certificate-preflight-order/run-knXaSd/result.json';failure=bound(failurepath)
assert failure['status']=='FAIL'and len(failure['cases'])==1 and failure['cases'][0]['status']=='FAIL'
assert 'MORPH_CERTIFICATE_STATUS'in failure['cases'][0]['error']and not failure['skips']and not failure['changedInputs']
failedrawpath=base/'certificate-owned-batch-check-3ERauB/result.json';failedraw=bound(failedrawpath)
assert failedraw['foreignComparison']==[dict(index=0,status='FAIL',error='Error: MORPH_CERTIFICATE_STATUS')]
defaultpath=root/'artifacts/engine-functional/N08/certificate-preflight-default/run-vEsWT0/result.json'
local=gate(defaultpath)['cases'][0]['details']
assert local['decision']=='DIAGNOSTIC_ONLY_FULL_FOREIGN_STATE_GATE_FAILED'and local['reduction']<.10
assert local['pairs']==31 and len(local['controls'])==3 and local['ownedAfterClose']==0
assert local['allocated']==local['deleted']==225
assert local['queryCounts']==dict(original=2,candidate=2)and local['queryPositions']==dict(original=[0,4],candidate=[0,0])
for p,h in local['candidateHashes'].items():bind(p,h)
for pattern in ['*certificate-submit-stages*.mjs','*certificate-admission-stages*.mjs','*certificate-preflight*.mjs',
                '*certificate-submit-stages*.py','*certificate-admission-stages*.py']:
    for p in(root/'scripts/engine-product').glob(pattern):bind(p)
for pattern in ['certificate-submit-*.log','certificate-admission-*.log','certificate-preflight-*.log']:
    for p in base.glob(pattern):
        if not any(x in p.name for x in ['record','sync','planning','verification']):bind(p)
assert not (base/'certificate-submit-targeted-lint.log').read_text(encoding='utf-8-sig').strip()
report=dict(identity='n08-certificate-submit-stages-progress/1',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
    status='NATIVE_ACTIVITY_QUERY_MEASURED_PREFLIGHT_NOT_PROMOTED',productionChanged=False,qualification='NOT_RUN',
    previousVerification=str(previouspath),historicalSourceBindings=[dict(path=p,expectedSha256=h,snapshot=s)for(p,h),s in aliases.items()],
    contracts=contracts,captures=captures,admission=dict(path=str(admissionpath),metrics=admission['metrics'],
        activityQueryShareOfCertificate=query/admission['certificateTotal']['meanMs']),
    failedFullState=dict(gate=str(failurepath),raw=str(failedrawpath),scope='Original control failed before candidate foreign-state comparison and timing. Full-state acceptance remains FAIL.'),
    defaultOnly=dict(gate=str(defaultpath),details=local,scope='Three fresh-default-context controls only; historical reused case id mentions foreign/errors but does not establish those checks. Full-state failure is not overridden.'),
    validation=dict(passiveRAFs=512,partitionedSubmissions=103,longWindowCallbacks=8400,normalRetirements=26,
        negativeControlExecutions=60,defaultTimingPairs=31,defaultControls=3,localGlObjectsRetired=225),
    findings=[
        'Current certificate submit mean1.2115/1.1941ms. Refined actual TRANSFORM_FEEDBACK_ACTIVE query mean0.6608ms,P951ms; range arithmetic mean0.0137ms. Query alone55.34percent of certificate interval. Native query wall time is not hardware GPU execution time.',
        'Retain separate state-save/error-check/source-copy/upload intervals. readPixels synchronous duration rounded to0at available timer resolution does not mean no queued work.',
        'Private preflight candidate preserves both activity queries and all generic/source-size/output checks, moves actual query positions from[0,4]to[0,0]relative to4deformation draws. Default paired submitmedian3.5to2.6ms,total9.0to8.2ms(8.889percent),belowfrozen10percent eligibility. No ordinary integration.',
        'Current parent request/demand remainsmean2.104/2.090ms; local palette/bounds improvements are not evidence that all ordinary remaining preparation disappeared.'],
    failuresPreserved=['InitialCRLF adapter anchor failed beforebrowser; originalscript/log and correction bound.','Full-state local probe failed at original-control MORPH_CERTIFICATE_STATUS with inactiveforeignfeedback; alreadyknownplatformfailure not recategorized as candidate success.','Freshdefault-only timing cannot repairfull-state gate and also missespredeclared10percent benefit. No retryforgreen.'],
    limitations=['Production sources unchanged. Prior ordinary inputP9585.7888ms is retained previous-source-identical evidence, not a new measurement in this diagnostic turn.',
        'No new human whole-window flicker acceptance. RAF-only,preserveDrawingBuffer=true,desynchronized=false,mainfence and0/4msmax2tasks unchanged.',
        'No pureCPU/GPUdriver/GCcausal attribution from synchronous calls. Prior deserialization/GC/browser evidence keeps its originalsourceanddenominator.',
        'N08A1/A2/A3NOT_RUN,fullframe/repetitions/Player/DPI/longrun incomplete; hearing,heapprivilege,131Rustignores and historicalfailures retained.'],
    next='Do not repeat activity-query deletion, directPBO or preflight relocation withoutnewmechanism. Remaining current ordinary request/demand mean2.09ms islarger; compare realcurrentpalette/bounds/visibility andresource preparation counts beforeanother optimization. Preserve noflicker andnumeric/lifecycle contracts.',hashes=hashes)
out=Path(tempfile.mkdtemp(prefix='certificate-submit-stages-progress-',dir=base))/'result.json'
out.write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
planpath=root/'docs/development/ENGINE-PLAN.json';plan=read(planpath)
task=next(t for m in plan['milestones']for t in m['tasks']if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING'and all(a['status']=='NOT_RUN'for a in task['acceptance'])
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append(
    '当前生产完成证书提交原生调用细分：两轮各256RAF、103完整提交，证书均值1.2115/1.1941ms；进一步51样本确认TRANSFORM_FEEDBACK_ACTIVE同步查询均值0.6608ms/P951ms，占该段55.34%，JS范围计算仅0.0137ms。保留状态保存、复制/上传、绘制、回读请求、错误检查和恢复分段；计时舍入为0不代表无GPU工作，墙钟不冒充硬件时间。两轮各4200回调、26出生身份进程正常退出、60分析/原窗口负控通过。状态读取前移隔离候选保留两次活动查询，实际查询位置由4次变形绘制前后[0,4]改为[0,0]；完整外部状态测试原版先报MORPH_CERTIFICATE_STATUS，保留FAIL。另新默认上下文31对完整事务中位9.0→8.2ms，仅8.89%未达事前10%门槛，225GL对象回收；该3控制诊断不替代失败完整门禁，不进入生产。CRLF构建锚点失败已归档修正。普通输入未重采，生产及防闪烁设置未改，N08资格NOT_RUN。')
task['implementation']['remaining'][0]=(
    '证书提交同步活动查询已实测约0.66ms；查询删除、直接PBO和状态读取前移均有已保留失败/无足够收益，不重复同一假设。当前普通路径请求/需求均值仍2.09ms，下一步按当前真实调用细分骨骼/包围盒/可见性与资源准备的实际重复工作，再决定优化。最近无诊断生产输入P9585.7888ms/max107.9575ms仍属上一轮同源码证据，本轮未产生新输入延迟结果。保留完整外部状态失败，禁止用默认上下文3控制替代完整验收；N08A1/A2/A3、完整帧/Player/DPI/重复/长时资格仍待完成。固定Tick、全部负载/校验、RAF-only、主帧屏障、preserveDrawingBuffer=true、desynchronized=false、0/4ms两任务不变，听音/堆特权/131Rust忽略/历史失败保留。')
planpath.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps(dict(path=str(out),bindings=len(hashes),status=report['status'])))
