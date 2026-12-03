"""Verify and register the numeric layer without granting full profile admission."""
import hashlib,json,math,shutil
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8-sig'))
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
raw_path=ROOT/'artifacts/engine-functional/r16-raw-profile-evaluator/record-1xegfv_x/record.json';raw=read(raw_path)
baseline_path=ROOT/'artifacts/engine-functional/r16-raw-profile-evaluator/checks-bl_u0qnw/result.json'
checks_path=ROOT/'artifacts/engine-functional/r16-raw-profile-evaluator/checks-cso10m0y/result.json'
baseline,checks=read(baseline_path),read(checks_path)
assert baseline['status']=='FAIL' and len(baseline['cases'])==1 and 'FileNotFoundError' in baseline['cases'][0]['error']
assert checks['status']=='PASS' and len(checks['cases'])==21 and all(c['status']=='PASS' for c in checks['cases'])
bindings={**raw['bindings'],**checks['bindings']}
for p,h in bindings.items():assert sha(p)==h,p
for report,path in [(baseline,baseline_path),(checks,checks_path)]:
 for p,h in report['bindings'].items():assert sha(path.parent/Path(p).name)==h,p
assert baseline['bindings'][str(ROOT/'scripts/engine/check-r16-raw-profile-evaluator.py')]==checks['bindings'][str(ROOT/'scripts/engine/check-r16-raw-profile-evaluator.py')]
policy=read(ROOT/'docs/design/ENGINE-ACCEPTANCE-POLICY-v2.json');thresholds={m['id']:m['activeValue'] for m in policy['metrics']}
assert raw['qualification']=='INCOMPLETE' and raw['formalAdmission'] is False
assert len(raw['evaluation']['groups'])==12 and raw['gpuRawSamples']==1844
for series,group in zip(raw['rawSeries'],raw['evaluation']['groups']):
 assert series['id']==group['id']
 for metric in group['metrics']:
  values=series['series'][metric['metric']];ordered=sorted(values);n=len(values)
  assert metric['count']==n and metric['p95']==ordered[math.ceil(n*.95)-1]
  assert metric['max']==max(values) and metric['threshold']==thresholds[metric['metric']]
  assert metric['exceedanceCount']==sum(x>metric['threshold'] for x in values)
assert sum(len(g['series']['R16.inputToComposedPixelP95Ms']) for g in raw['rawSeries'])==240
cycles=read(ROOT/'artifacts/engine-functional/r16-workbench-ui-retention/run-yluUTg/cycles.json')
for group in raw['processBoundaryProfiles']:
 actual=[row for row in cycles if row['dpi']==group['dpi']]
 sums=[sum(p['memory']['workingSetSize'] for p in row['processes'])/1024 for row in actual]
 assert len(sums)==13 and max(sums)==group['peakObservedSumMiB']
 assert sums==[row['observedSumRssMiB'] for row in group['boundaries']]
 assert group['qualification']=='INCOMPLETE' and group['diagnosticOnly']
assert len(raw['sourceCurrency']['changes'])==40 and raw['sourceCurrency']['status']=='STALE'
protected=['lib/roadmap.ts','docs/design/ENGINE-FUNCTIONAL-PLAN.json','docs/design/ENGINE-ACCEPTANCE-POLICY-v2.json','docs/design/R16-MEASUREMENT-CONTRACT.json','docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json','docs/testing/R17-ORIGINAL-CASE-ASSEMBLY-v2.json']
before={p:sha(ROOT/p) for p in protected}
status_path=ROOT/'docs/testing/R16-ACCEPTANCE-V2-STATUS.json';workflow_path=ROOT/'docs/ENGINE-FRAMEWORK-WORKFLOW.md'
for p in [status_path,workflow_path]:
 backup=raw_path.parent/(p.name+'.before');assert not backup.exists(),'Inspect existing registration before retry';shutil.copyfile(p,backup)
status=read(status_path);formal=status['formalProgress'].copy();assert formal['accepted']==33 and formal['total']==48
receipt={'path':raw_path.relative_to(ROOT).as_posix(),'sha256':sha(raw_path)}
assert 'rawProfileEvaluator' not in status
status['receipts']['rawProfileEvaluator']=receipt
status['status']='READINESS_AND_RAW_NUMERIC_LAYERS_IMPLEMENTED_CURRENT_QUALIFICATION_INCOMPLETE'
status['rawProfileEvaluator']={**receipt,'status':'RAW_NUMERIC_LAYER_IMPLEMENTED_AND_VERIFIED','contract':'docs/testing/R16-RAW-PROFILE-EVALUATOR-v2.json','module':'scripts/engine/r16_raw_profile_evaluator.py','checks':{'path':checks_path.relative_to(ROOT).as_posix(),'sha256':sha(checks_path),'cases':21},'preservedMissingModuleBaseline':{'path':baseline_path.relative_to(ROOT).as_posix(),'sha256':sha(baseline_path)},'commands':['python -X utf8 scripts/engine/check-r16-raw-profile-evaluator.py','python -X utf8 scripts/engine/evaluate-r16-recorded-raw-profiles.py'],'actualRawGroups':12,'rawInputActions':240,'rawGpuSamples':1844,'workbenchBoundaries':39,'recordedPlayerSourceDrift':40,'scope':'Nearest-rank/raw duration and capacity/alert reductions; tick-weighted CPU; coherent explicitly observed process sums. Recomputed actual recorded Player groups and instrumented UI-only Workbench Electron subsets. No source/GPU/memory/functional coverage promotion.','remaining':'Connect to frozen current complete profiles and domain coverage evaluators; current-source admission, complete Studio GPU frame association, full process membership/peaks, independent bounded-trend calibration, observer parity and original case dimensions are still required. Numeric evidence cannot complete a case.','qualification':'INCOMPLETE','formalAdmission':False}
status['next'][3]='The v2 raw numeric evaluator is now implemented and exercised on actual records. Use it for exact per-run reductions and coherent process snapshots; finish current-source/domain coverage admission and collect only missing scoped qualification profiles. Historical source drift, partial Electron process sets, missing Studio compositor/GPU association and uncalibrated retention remain explicit gaps, never numerical PASS.'
status_path.write_text(json.dumps(status,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
workflow=workflow_path.read_text(encoding='utf-8');heading='# 引擎框架开发方法\n\n';assert workflow.startswith(heading)
paragraph='2026-10-12 R16 v2原始数值评估层：新增r16_raw_profile_evaluator.py，从完整原始序列逐组计算最近秩P50/P95/P99、最大值、原阈值超限次数；CPU按总CPU/总提交Tick加权，进程峰值按同一观察边界的当前工作集求和，独立进程峰值不相加。原模块缺失0/1基线保留，同一演员21/21通过，覆盖分项/调查/硬限制分类、无效数字/时钟/进程身份拒绝、不池化失败轮次及数值全绿不授予资格。实接12组历史Player原始240动作、1844 GPU时间戳和39周期Workbench进程边界，独立重算确认；40项历史源绑定已变化，原结果不改写。Workbench仅Electron子集且有观察扰动，按DPI分别报告978.296875/974.75390625/1082.078125MiB观察峰值，不冒充完整进程树或资格。见[原始数值评估记录](../artifacts/engine-functional/r16-raw-profile-evaluator/record-1xegfv_x/record.json)。这补全了可执行数值层；完整当前档案准入、功能/工作量覆盖、Studio GPU呈现关联和趋势标定仍未完成，保持INCOMPLETE、正式33/48及原预算。未启动新窗口/设备、重跑长测、修改产品或安装发布。\n\n'
workflow_path.write_text(heading+paragraph+workflow[len(heading):],encoding='utf-8')
assert before=={p:sha(ROOT/p) for p in protected};assert read(status_path)['formalProgress']==formal
verification={'status':'PASS','record':receipt,'checks':21,'rawGroups':12,'rawActions':240,'rawGpuSamples':1844,'memoryBoundaries':39,'preservedBaseline':str(baseline_path),'protected':before,'formalProgress':formal,'registrationScript':{'path':str(Path(__file__)),'sha256':sha(__file__)},'updated':{str(p.relative_to(ROOT)):sha(p) for p in [status_path,workflow_path]}}
(raw_path.parent/'registration.json').write_text(json.dumps(verification,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps({'status':'PASS','record':receipt,'protected':len(protected),'formalProgress':formal},ensure_ascii=False))
