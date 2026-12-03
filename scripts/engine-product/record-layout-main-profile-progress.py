"""Record current main-profile evidence, its inference limits and analyzer rejection."""
import hashlib
import json
import pathlib
import tempfile

root=pathlib.Path.cwd()
load=lambda p:json.loads(pathlib.Path(p).read_text(encoding='utf8'))
sha=lambda p:hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()
folder=root/'artifacts/engine-product/N08/studio-engine-profile-prepared-4fPIX4/capture-5rLRrt'
attribution_path=folder/'main-pulse-attribution.json';attribution=load(attribution_path)
gate_path='artifacts/engine-functional/N08/studio-engine-profile-main-cpu/run-jC75Wu/result.json'
gate=load(gate_path);raw=load(folder/'result.json');ledger=load(folder/'ledger.json')['report']
assert gate['status']=='PASS' and len(gate['cases'])==1
assert gate['failures']==gate['skips']==gate['changedInputs']==[]
assert raw['measurement']['status']=='PROFILE_CAPTURED' and raw['measurement']['qualification']=='NOT_RUN'
assert raw['profileRuntime']['status']=='paused'
assert raw['profileRuntime']['hostScheduleOverload']==dict(version='engine-host-schedule/1',initialDebtNs=105936679,tick=164)
assert ledger['status']==ledger['completionClock']['status']=='COMPLETE' and len(ledger['commits'])==164
assert ledger['omitted']==ledger['completionClock']['omitted']==0
assert raw['retirement']==dict(checked=13,alive=[]) and raw['exit']==dict(code=0,signal=None)
assert attribution['profileSamples']==10079 and attribution['clock']['anchors']==43
assert abs(attribution['clock']['uncertaintyMs']-.4089)<1e-8
assert len(attribution['gaps'])==3 and all(g['originalBracketSamples']==0 for g in attribution['gaps'])
first=attribution['gaps'][0]
assert first['inferredContainedSamples']==21
assert [(n['frame']['functionName'],n['samples']) for n in first['nodes']]==[('(idle)',20),('postMessage',1)]
hashes={}
def include(p,expected=None):
    h=sha(p);assert expected is None or h==expected,p
    hashes[str(p)]=h
for mapping in [gate['hashes'],gate['artifactHashes'],attribution['hashes']]:
    for p,h in mapping.items():include(p,h)
failure_log=root/'artifacts/engine-product/N08/native-pose-layout-main-analysis.log'
assert 'assert(prepare)' in failure_log.read_text(encoding='utf8')
for p in [__file__,gate_path,attribution_path,failure_log,folder/'workbench.png',folder/'ledger.json',folder/'owned.json',
          'scripts/engine-product/analyze-send-main-profile.mjs','docs/development/contracts/N08-LAYOUT-MAIN-PROFILE.json']:
    include(p)
record=dict(identity='n08-layout-main-profile-progress/1',status='MAIN_PROFILE_CAPTURED_WITH_BOUNDED_ALIGNMENT_INFERENCE',qualification='NOT_RUN',
    gate=gate_path,cpu=raw['cpu'],overload=raw['profileRuntime']['hostScheduleOverload'],commits=164,ledger='COMPLETE',omitted=0,retirement=raw['retirement'],normalExit=raw['exit'],
    clock=attribution['clock'],gaps=attribution['gaps'],
    finding='Three retained playback pulse gaps. In the32.13ms gap,21samples fully fit the inferred alignment bracket:20idle and1postMessage. Later25.19/27.17ms gaps also include detached render freezing and publication charging samples. No unique JS/GC/native/OS cause follows; original54.34ms inspector bracket alone yields zero contained samples.',
    analyzerFailure='Existing sender-gap analyzer produced valid source-map weights, then rejected assert(prepare): its exact prepare-end/post-start equality does not hold for the compound instrumentation. Original failure kept; pulse analysis independently validates deltas and applies the previously established private-function alignment inference.',
    limitations=attribution['limitations']+['13PID-birth retirements passed for the diagnostic session; this is not the ordinary4200-window qualification or its12 corruption controls.','Profiler capture PASS does not make the paused runtime PASS. No forced GC, OS priority changes, hardware attribution or allocator ownership claim.'],hashes=hashes)
plan_path=root/'docs/development/ENGINE-PLAN.json';plan=load(plan_path)
task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
assert not any('layout-main-profile-progress-' in p for p in task['evidence'])
out=pathlib.Path(tempfile.mkdtemp(prefix='layout-main-profile-progress-',dir=root/'artifacts/engine-product/N08'))/'result.json'
out.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('当前主进程15秒有界采样取得10079个有效非负间隔样本，164次提交账本完整、13个PID身份均退出；运行仍因105.94ms积压暂停。原始54.34ms时钟区间无法容纳停顿内完整样本；43个私有冻结函数锚点将推断区间收窄至0.409ms，32.13ms停顿内21个样本为20idle/1postMessage，后续停顿含冻结/发布计费。保留旧发送分析器assert(prepare)失败及独立区间分析，不将采样标签当唯一JS或OS原因，不计性能验收。')
task['implementation']['remaining'][0]='依据已绑定的主进程区间与有界采样继续解决普通入口积压：区分V8 idle/native消息泵等待与可重复的冻结/发布计费工作，先做针对性工作量和生命周期等价验证，再修改I/O或发布链路。保持60Hz/100ms及原有失败边界；完成全部负载/DPI/重复/真实呈现/输入/持续档案，外部设备与管理员终端待验收保留。'
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(result=str(out),status=record['status'],clock=record['clock'],overload=record['overload'],retirement=record['retirement']),ensure_ascii=True))
