"""Bind successful input/correctness evidence and failed ordinary qualification separately."""
import datetime,hashlib,json,shutil,tempfile,sys
from pathlib import Path
root=Path.cwd();base=root/'artifacts/engine-product/N08'
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8-sig'))
def sha(p):
 with Path(p).open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
if len(sys.argv)==3 and sys.argv[1]=='verify':
 record=read(sys.argv[2])
 for p,h in record['hashes'].items():assert sha(p)==h,p
 text=(base/'pose-dependency-planning.log').read_text(encoding='utf-8-sig');planning=json.JSONDecoder().raw_decode(text[text.index('{'):])[0]
 assert planning['status']=='PASS_PLAN_AND_ISOLATION' and (planning['tasks'],planning['acceptance'],planning['accepted'])==(27,81,20)
 result=dict(identity='n08-pose-dependency-final/1',status=record['status'],progress=str(Path(sys.argv[2]).resolve()),progressSha256=sha(sys.argv[2]),verifiedBindings=len(record['hashes']),summary=record['summary'],next=record['next'],planning=planning,ordinaryAdopted=False,qualification='NOT_RUN')
 output=base/'pose-dependency-final-verification.json';assert not output.exists();output.write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8');print(json.dumps(dict(result=str(output),bindings=len(record['hashes']))));sys.exit(0)
out=Path(tempfile.mkdtemp(prefix='pose-dependency-progress-',dir=base));hashes={};aliases={};snapshots=[]
for prefix in ['docs/development','public/engine-product/docs/development']:
 for name in ['ENGINE-PLAN.json','ENGINE-CHECKLIST.md','ENGINE-DEVELOPMENT.md','ENGINE-BASELINE.md','ENGINE-BASELINE.json','RESET-RECORD.md']:
  p=root/prefix/name
  if p.exists():
   target=out/'before'/prefix/name;target.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(p,target);aliases[str(p.resolve())]=target;snapshots.append(dict(source=str(p),snapshot=str(target),sha256=sha(target)))
probe=root/'scripts/engine-product/pose-dependency-functional-probe.mjs';tested=base/'pose-dependency-functional-probe-validated.mjs'
assert probe.read_text(encoding='utf-8').replace(' // oxlint-disable-next-line typescript/unbound-method -- Saved prototype methods are invoked with the actual context as explicit receiver.\n','')==tested.read_text(encoding='utf-8')
def bind(path,expected=None):
 p=Path(path).resolve();p=aliases.get(str(p),p)
 if expected is not None and sha(p)!=expected and p==probe and sha(tested)==expected:p=tested
 digest=hashes.setdefault(str(p),sha(p));assert expected is None or digest==expected,str(p);return p
def verify(entries):
 for p,h in entries.items():bind(p,h)
def gate(relative,count,status='PASS'):
 p=root/'artifacts/engine-functional'/relative/'result.json';r=read(bind(p));assert r['status']==status and len(r['cases'])==count and not r['skips'] and not r['changedInputs']
 assert all(c['status']==status for c in r['cases']);assert len(r['failures'])==(0 if status=='PASS' else count);verify(r['hashes']);verify(r['artifactHashes']);return r
prior=read(bind(base/'pose-lead-final-verification.json'));bind(prior['progress'],prior['progressSha256'])
manifest=read(bind(base/'pose-dependency-candidate-P8svMU/manifest.json'));bind(manifest['contract'],manifest['contractSha256'])
for r in manifest['sources']:bind(r['path'],r['originalSha256']);bind(r['candidate'],r['sha256'])
for p in (root/'docs/development/contracts').glob('N08-POSE-DEPENDENCY*.json'):
 r=read(bind(p));verify(r.get('hashes',{}));verify(r.get('methods',{}))
for p,n in [('N08/pose-dependency/run-TXvuaQ',4),('N08/pose-lead-picture/run-oJbw6t',2),('N08/pose-dependency-functional/run-TILMik',1),('N08/pose-dependency-pending-unmount/run-hOvpNG',1),('N08/pose-dependency-input/run-we7SjW',1),('N08/pose-dependency-input/run-OpUAOF',1),('N08/pose-dependency-input/run-Fo5vEn',1),('N08/pose-dependency-input/run-TZzqrg',1),('N08/pose-dependency-window/run-wPuZqj',1),('N08/pose-dependency-stages-diagnostic/run-zufRZo',1)]:gate(p,n)
gate('N08/pose-dependency-window/run-elhLId',1,'FAIL')
analysis=read(bind(base/'pose-dependency-input-analysis.json'));verify(analysis['hashes']);assert analysis['decision']=='PASS_CANDIDATE_INPUT_ABBA_REQUIRES_ORDINARY_AND_LIFECYCLE'
assert analysis['controlAbsoluteBudgets']==[True,False]
assert [a['changedInputConsumed'] for a in analysis['arms']][1:3]==[12,19]
failure=read(bind(base/'pose-dependency-overload-analysis.json'));verify(failure['hashes']);assert failure['decision']=='ORDINARY_WINDOW_FAILED_NO_ADOPTION'
assert failure['completedDraws']==3060 and failure['overload']['initialDebtNs']==122267635
types=read(bind(base/'pose-dependency-types.log'));assert types['status']=='PASS'
for r in types['sources']:bind(r['candidate'],r['sha256'])
for name,count in [('pose-dependency-lint.json',4),('pose-dependency-lifecycle-final-lint.json',3)]:
 lint=read(bind(base/name));assert not lint['diagnostics'] and lint['number_of_files']==count and lint['number_of_rules']==208
build=read(bind(base/'native-run-loop-stages-build-lnwol434/result.json'));assert build['status']=='PASS';verify(build['hashes']);verify(build['binaries']);assert len(build['runs'][0]['cases'])==2
for r in build['runs']:bind(r['log'],r['logHash'])
raw=read(base/'studio-engine-profile-prepared-sfuxbd/capture-aJmBH7/result.json');pid=raw['runningProcesses']['nativeIdentities'][0]['pid'];assert pid==25868 and raw['retirement']==dict(checked=11,alive=[])
assert not (base/f'native-run-loop-stages-build-lnwol434/trace-{pid}.json').exists()
for directory in [root/'scripts/engine-product',base]:
 for pattern in ['*pose-dependency*','*native-run-loop-stages*']:
  for p in directory.glob(pattern):
   if p.is_file() and not p.name.endswith(('record.log','flush-build.log')):bind(p)
bind(__file__);bind(probe)
summary=('实现仅按真实姿态依赖失效的预提交候选，保留全帧输入替换与GPU完整校验，未合入生产。'
 '120输入ABBA四窗全部完整：A1/B1/B2/A2 P95为99.0017/92.0013/96.8986/101.3870ms，两B均通过100ms及相对对照门槛；末轮A超预算原样保留。两B实际跨输入复用12/19次，最多1候选，停止后0。'
 '完整普通A4200绘制通过；B在3060绘制、原生Tick3796因122.267635ms调度积压保护暂停，普通资格失败且不采用，不用部分帧率或输入通过覆盖失败。末3提交间隔139.3284ms，模拟70.4054ms，剩余68.9230ms尚未归因。'
 '新增真实原生SDK姿态输入到普通EngineViewport功能检查：142MB量级GPU输出与真实采样Tick参考逐字节一致，真实未来候选提交/消费被观测；1120角色帧龄检查最大3，49个同步对象全回收。提交前/后取消、实际坏GPU输出拒绝、设备丢失及重建通过。另测候选已提交未完成时真实组件卸载，候选取消且GL/同步归零。'
 '保留首轮静止快照测试未触发普通预提交的覆盖不足、测试RAF放行早于IPC快照及取消句柄的夹具失败，收紧普通提交检查并修正夹具，没有放松产品断言。'
 '隔离原生分段/线程CPU诊断版完成2项测试及构建，同负载诊断4200绘制采集通过，但普通停止会直接退休原生进程，未执行Close写出，分段记录缺失；本次不构成归因或合入资格，也不取代原失败。已冻结暂停边界写出修正并启动新诊断构建。N08-02保持IMPLEMENTING，所有性能资格NOT_RUN。')
remaining=('先完成暂停边界写出的隔离原生分段诊断构建与一次固定窗口采集，必须确认实际进程有对应分段数据，不能以采集PASS替代诊断成功。'
 '按等待/解码/执行/编码/发送墙钟及聚合线程CPU定位先前完整普通窗口的过载瓶颈；没有复现时明确边界，不宣称已解释偶发122ms积压。保留100ms过载保护、不跳Tick、不静默续跑。'
 '修复后需重新冻结有实质变更的候选及比较方法，完成普通窗口与输入预算、必要生命周期，再合入普通路径并验证生产入口；当前生产源码仍未采用姿态预提交。'
 '稳定60Hz需模拟和新画面分别满足预算，完整帧P95、Player/多DPI/档位/长期资格尚未完成；既定听音和管理员采样暂缓保持，不再请求闪烁确认。')
record=dict(identity='n08-pose-dependency-progress/1',status='INPUT_AND_POSE_LIFECYCLE_PASS_ORDINARY_OVERLOAD_REMAINS',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),summary=summary,next=remaining,ordinaryAdopted=False,qualification='NOT_RUN',hashes=hashes,sourceAndPlanSnapshots=snapshots,pendingDiagnostic=dict(builder='scripts/engine-product/build-native-run-loop-stages-flush.py',sessionId=15575,log='artifacts/engine-product/N08/native-run-loop-stages-flush-build.log'))
p=out/'result.json';p.write_text(json.dumps(record,ensure_ascii=False,indent=2),encoding='utf-8')
planPath=root/'docs/development/ENGINE-PLAN.json';plan=read(planPath);task=next(t for m in plan['milestones']for t in m['tasks'] if t['id']=='N08-02');assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
task['evidence'].append(p.relative_to(root).as_posix());task['implementation']['completed'].append(summary);task['implementation']['remaining'][0]=remaining
planPath.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf-8');print(json.dumps(dict(result=str(p),bindings=len(hashes))))
