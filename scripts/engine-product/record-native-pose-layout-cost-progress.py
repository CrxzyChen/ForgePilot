"""Bind current bounded native/Worker/main diagnostics without performance qualification."""
import hashlib
import json
import pathlib
import tempfile

root = pathlib.Path.cwd()
load = lambda p: json.loads(pathlib.Path(p).read_text(encoding='utf8'))
sha = lambda p: hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()
folder = root/'artifacts/engine-product/N08/studio-engine-profile-prepared-4fPIX4/capture-zmbcAG'
analysis_path = folder/'native-compound-cost-analysis.json'
analysis = load(analysis_path)
timeline = load(folder/'compound-timeline-analysis.json')
assert analysis['status']=='PAIRED_NATIVE_DIAGNOSTIC' and analysis['windowStatus']=='FAIL'
assert analysis['coverage']['records']==128 and analysis['coverage']['bytes']==32347
assert analysis['coverage']['timeline']==dict(seen=2711,retained=2711,overwritten=0,frozenAtOverload=True,pairedTicks=[1,133],pairs=133,nativeOrdinals=[4,136])
assert analysis['overload']==dict(version='engine-host-schedule/1',initialDebtNs=105439256,tick=133)
assert analysis['normalExit']==dict(code=0,signal=None)
hashes={}
def include(p): hashes[str(p)]=sha(p)
def bind(mapping):
    for p,h in mapping.items():
        assert sha(p)==h,p
        include(p)
bind(analysis['hashes'])
gate_path='artifacts/engine-functional/N08/studio-engine-profile-window/run-Pa8n02/result.json'
gate=load(gate_path)
assert gate['status']=='FAIL' and len(gate['cases'])==len(gate['failures'])==1
assert gate['changedInputs']==gate['skips']==[]
bind(gate['hashes']);bind(gate['artifactHashes']);include(gate_path)
before_path='artifacts/engine-product/N08/layout-cost-analysis-before-noaukq97/result.json'
for row in load(before_path)['sources']:
    assert sha(row['snapshot'])==row['sha256'];include(row['snapshot'])
prior_path='artifacts/engine-product/N08/native-pose-layout-progress-asauu7bk/result.json'
prior=load(prior_path)
assert prior['status']=='STATELESS_LAYOUT_DELIVERY_VERIFIED'
assert prior['window']['status']=='FAIL' and prior['window']['commits']==152
long_request=max(analysis['joined'][1:],key=lambda r:r['timeline']['requestMs'])
assert long_request['tick']==8 and len(long_request['overlappingMainPulseGaps'])==1
for p in [__file__,analysis_path,before_path,prior_path,folder/'failure.png',folder/'native-compound-cost-receipt.json']:
    include(p)
record=dict(identity='n08-native-pose-layout-cost-progress/1',status='CURRENT_LAYOUT_DIAGNOSTIC_PAIRED',qualification='NOT_RUN',
    ordinaryWindow=prior['window'],diagnosticWindow=dict(gate=gate_path,progress=analysis['progress'],overload=analysis['overload'],coverage=analysis['coverage'],cleanup=analysis['normalExit']),
    nativeStats=analysis['nativeStats'],playbackCommitRate=analysis['playbackCommitRate'],phases=timeline['phases'],
    longestMeasuredRequest=long_request,
    finding='Tick8 request30.2005ms coincides with30.2314ms main pulse gap, while native handler4.8748ms/frame preparation0.0725ms/pipe flush0.0147ms. Native records1..64 show pipe flush maximum0.045ms. Correlation identifies main delivery/event-loop scheduling as a candidate, not a unique allocator/CPU/OS cause. Later ticks121..133 also have larger native replies and projection costs after the unchanged fixture changes all controller speeds at tick120.',
    nextStep='Capture bounded main-thread execution attribution around ordinary playback before changing process ownership or scheduler semantics. Retain original authoritative order, controls and100ms overload protection.',
    visualInspection='Actual failure.png inspected: full neutral grid and blue actors, Combined132 atTick133, paused, no resource placeholder.',
    limitations=analysis['limitations']+['Native duration trace ends at64; do not extrapolate it to failure at133. The ordinary untraced window failed separately at152.','Diagnostic ring and stderr instrumentation can perturb scheduling. No comparative throughput claim, final PID-birth negatives or performance acceptance.','Only analysis limitation text changed to report actual ring overwrite count and failure tick; original analysis sources are preserved.'],hashes=hashes)
plan_path=root/'docs/development/ENGINE-PLAN.json';plan=load(plan_path)
task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
assert not any('native-pose-layout-cost-progress-' in p for p in task['evidence'])
out=pathlib.Path(tempfile.mkdtemp(prefix='native-pose-layout-cost-progress-',dir=root/'artifacts/engine-product/N08'))/'result.json'
out.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('布局去重后的有界分段诊断保留2711/2711时间线记录、133个完整Tick配对和前64Tick的128条原生记录。Tick8请求30.20ms与主进程30.23ms脉冲间隔重叠，而原生处理4.87ms、管道写入0.015ms；前64Tick管道写入最大0.045ms。诊断窗口仍在Tick133以105.44ms积压暂停，正常退出；该相关性用于继续归因主进程停顿，不宣称唯一原因或性能资格。')
task['implementation']['remaining'][0]='先对当前普通播放进行有界主进程执行归因，解释请求延迟与事件循环间隔的重叠，再决定是否调整I/O所有权或消除具体同步工作；保留60Hz/100ms、有序提交与失败处理。继续全部负载/DPI/三次重复/真实呈现/输入/持续档案，听音、管理员终端和其他设备待验收项不冒充通过。'
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(result=str(out),status=record['status'],diagnosticWindow=record['diagnosticWindow'],nextStep=record['nextStep']),ensure_ascii=True))
