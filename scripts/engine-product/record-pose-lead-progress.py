"""Retain both throughput improvements and both failed input budgets."""
import datetime
import importlib.util
import json
import math
import shutil
import statistics
import sys
import tempfile
from collections import Counter
from pathlib import Path
root=Path.cwd();base=root/'artifacts/engine-product/N08'
def module(name,file):
    spec=importlib.util.spec_from_file_location(name,root/'scripts/engine-product'/file)
    value=importlib.util.module_from_spec(spec);spec.loader.exec_module(value);return value
first=module('lead_record','analyze-pose-lead.py');second=module('lead_task_record','analyze-pose-lead-task.py')
read,sha=first.read,first.sha
if len(sys.argv)==3 and sys.argv[1]=='verify':
    path=Path(sys.argv[2]).resolve();record=read(path)
    for p,digest in record['hashes'].items():assert sha(p)==digest,p
    text=(base/'pose-lead-planning.log').read_text(encoding='utf-8-sig')
    planning=json.JSONDecoder().raw_decode(text[text.index('{'):])[0]
    assert planning['status']=='PASS_PLAN_AND_ISOLATION'
    assert (planning['tasks'],planning['acceptance'],planning['accepted'])==(27,81,20)
    final=base/'pose-lead-final-verification.json';assert not final.exists()
    final.write_text(json.dumps(dict(identity='n08-pose-lead-final/1',status=record['status'],progress=str(path),
        progressSha256=sha(path),verifiedBindings=len(record['hashes']),summary=record['summary'],next=record['next'],
        planning=planning,qualification='NOT_RUN',ordinaryAdopted=False),ensure_ascii=False,indent=2),encoding='utf-8')
    print(json.dumps(dict(result=str(final),bindings=len(record['hashes']))));sys.exit(0)

out=Path(tempfile.mkdtemp(prefix='pose-lead-progress-',dir=base));aliases={};snapshots=[];hashes={}
for prefix in ['docs/development','public/engine-product/docs/development']:
    for name in ['ENGINE-PLAN.json','ENGINE-CHECKLIST.md','ENGINE-DEVELOPMENT.md','ENGINE-BASELINE.md','ENGINE-BASELINE.json','RESET-RECORD.md']:
        source=root/prefix/name
        if source.exists():
            target=out/'before'/prefix/name;target.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(source,target)
            aliases[str(source.resolve())]=target;snapshots.append(dict(source=str(source),snapshot=str(target),sha256=sha(target)))
def bind(path,expected=None):
    path=Path(path).resolve();path=aliases.get(str(path),path);digest=hashes.setdefault(str(path),sha(path))
    assert expected is None or expected==digest,str(path)
    return path
def verify(entries):
    for p,digest in entries.items():bind(p,digest)
bind(__file__)
prior=read(bind(base/'shadow-overlap-final-verification.json'));bind(prior['progress'],prior['progressSha256'])
manifests=[]
for p in ['pose-lead-candidate-xKBNCK/manifest.json','pose-lead-task-candidate-fFcXfj/manifest.json']:
    manifest=read(bind(base/p));bind(manifest['contract'],manifest['contractSha256'])
    for row in manifest['sources']:bind(row['path'],row['originalSha256']);bind(row['candidate'],row['sha256'])
    manifests.append(manifest)
# These unchanged implementations reuse current unit evidence; the renderer has new real integration checks.
for name in ['selected-animation-cadence.ts','webgl-controller-model-resource.ts']:
    rows=[next(r for r in m['sources'] if r['path'].endswith(name)) for m in manifests]
    assert rows[0]['sha256']==rows[1]['sha256']
for p in (root/'docs/development/contracts').glob('N08-POSE-LEAD*.json'):
    contract=read(bind(p))
    for row in contract.get('sources',[]):bind(row['path'],row['sha256']);bind(row['snapshot'],row['sha256'])
    for path,digest in contract.get('methods',{}).items():bind(path,digest)
    for path,digest in contract.get('hashes',{}).items():
        # First input preflight failed before sampling; keep its original helper binding explicitly.
        if sha(path)!=digest and path.endswith('capture-pose-lead-input.mjs'):
            bind(base/'pose-lead-input-before-method-fix.mjs',digest)
        else:bind(path,digest)
gates=[]
def gate(path,count):
    value=read(bind(path));assert value['status']=='PASS' and len(value['cases'])==count
    assert all(c['status']=='PASS' for c in value['cases'])
    assert not value['failures'] and not value['skips'] and not value['changedInputs']
    verify(value['hashes']);verify(value['artifactHashes']);gates.append(str(path))
for relative,count in [
    ('R15/selected-cadence-math/run-fQBTgx',3),('N08/pose-lead/run-3VHagB',4),
    ('N08/pose-lead-picture/run-NVMqFh',2),('N08/pose-lead-task/run-U83hr7',4),
    ('N08/pose-lead-picture/run-UZb4W7',2),('N08/pose-lead-input/run-bF63B7',1),
    ('N08/pose-lead-input/run-irDsCc',1),('N08/pose-lead-task-input/run-bzCeLZ',1),
    ('N08/pose-lead-task-input/run-Js3Jpq',1),
]:gate(root/'artifacts/engine-functional'/relative/'result.json',count)
windows=[
    ['studio-engine-profile-prepared-ZiA5fg/capture-VXW0ML/result.json','studio-engine-profile-prepared-dVYIi7/capture-s3hBYa/result.json'],
    ['studio-engine-profile-prepared-KZjBPJ/capture-NWDdY9/result.json','studio-engine-profile-prepared-nWwiBp/capture-l9dXzs/result.json'],
]
for paths,folder,analyzer,name,negative_count in zip(windows,['pose-lead-window','pose-lead-task-window'],[first,second],['pose-lead-analysis.json','pose-lead-task-analysis.json'],[11,12]):
    raws=[base/p for p in paths]
    for raw in raws:
        matches=[p for p in (root/'artifacts/engine-functional/N08'/folder).glob('run-*/result.json') if str(raw.resolve()) in read(p).get('artifactHashes',{})]
        assert len(matches)==1;gate(matches[0],1)
    result=read(bind(base/name));verify(result['bindings'])
    for k,v in json.loads(json.dumps(analyzer.analyze(*map(read,raws)))).items():assert result[k]==v,k
    assert result['decision']=='ELIGIBLE_FOR_INPUT_ABBA' and len(result['negativeControls'])==negative_count
for name in ['pose-lead-input-failure.json','pose-lead-task-input-failure.json']:
    result=read(bind(base/name));verify(result['hashes'])
    assert result['decision']=='REJECT_ABSOLUTE_INPUT_BUDGET_STOP_ABBA_AFTER_B1'
    assert result['remainingArms']=='B2_AND_A2_NOT_RUN_AFTER_ABSOLUTE_FAILURE'
    for arm in result['arms']:
        raw=read(arm['path']);rows=raw['inputs'];assert len(rows)==120
        assert raw['sourcePreserved'] and raw['exit']==dict(code=0,signal=None) and raw['retirement']==dict(checked=11,alive=[])
        phases={'dispatchToAck':[],'ackToPublicationObserved':[],'publicationToPixelDecoded':[],'fullUpperBound':[]}
        for i,r in enumerate(rows):
            assert r['index']==i and r['value']==int(i%2==0)
            points=[r['startedAt'],r['ackedAt'],r['publicationGate']['readyAt'],r['accepted']['completedAt']]
            assert all(math.isfinite(v) for v in points) and points==sorted(points)
            assert abs(points[-1]-points[0]-r['upperBoundMs'])<1e-7
            for key,v in zip(list(phases)[:3],[b-a for a,b in zip(points,points[1:])]):phases[key].append(v)
            phases['fullUpperBound'].append(r['upperBoundMs'])
        assert arm['phasesMs']=={k:dict(mean=statistics.mean(v),p95=sorted(v)[113],maximum=max(v)) for k,v in phases.items()}
        assert arm['events']==dict(Counter(e['event'] for e in raw['poseLead']['events']))
        assert arm['lifetime']==raw['poseLeadAfterStop']
    assert result['arms'][0]['phasesMs']['fullUpperBound']['p95']<=100<result['arms'][1]['phasesMs']['fullUpperBound']['p95']
    assert result['arms'][1]['events']['cancel']>0 and result['arms'][1]['lifetime']==dict(active=0,maxActive=1,errors=0)
for name in ['pose-lead-types.log','pose-lead-task-types.log']:
    result=read(bind(base/name));assert result['status']=='PASS'
    for row in result['sources']:bind(row['candidate'],row['sha256'])
lint=read(bind(base/'pose-lead-final-lint.json'));assert not lint['diagnostics'] and lint['number_of_files']==12 and lint['number_of_rules']==208
failed=read(bind(root/'artifacts/engine-functional/N08/pose-lead-task/run-AhXEPt/result.json'));assert failed['status']=='FAIL' and len(failed['failures'])==1
for directory in [root/'scripts/engine-product',base]:
    for path in directory.glob('*pose-lead*'):
        if path.is_file() and path.name!='pose-lead-record.log':bind(path)
assert sha(root/'studio/electron/renderer/EngineViewport.tsx')=='924cab24935117c5b5ca08a948f13231fcd0e8207dc5b592636672d8e7447c99'
summary=(
    '实现并测量两版单候选姿态预提交隔离架构：只有全部当前角色处于原姿态截止前一帧才预备私有候选，当前帧继续使用已验证姿态；下一帧完整校验后消费，按真实采样帧计龄而非发布帧归零。'
    '保留所有GPU输出校验、单候选/原预算/0和4ms任务上限及RAF发布；真正提交时重算剩余资源预算，资源/代际/owner/input修订失效取消。未改生产默认源码。'
    '第一版在当前主帧完成信号之后立即提交，完整1198对象A/B各4200绘制，600暖机后3600窗口47.8811→58.4744回调/s（+22.12%），新画面46.1254→57.5648/s（+24.80%）。'
    '各602观测帧/19264角色决策确认最大采样帧龄仍3；194次预提交严格在主帧信号后，6208角色样本来自已验证的前一帧，实际GPU批次数150→199，最多1候选，停止后0。'
    '其输入ABBA在B1绝对预算失败后停止：A1与B1各120反馈像素样本完整，P9596.5372→110.7253ms；不得因采集gate为PASS就当性能通过。B2/A2明确NOT_RUN。'
    '闭合时间线显示第一版平均回执13.8600→17.3547ms、回执后至发布观测37.3294→38.7414ms、发布观测至像素解码14.6269→27.6533ms；这不是纯GPU或物理输入归因。输入窗口实际30次未来候选取消，原11进程退休通过。'
    '据此实现第二版，把提交移入已有准备任务并覆盖快照未变化路径，无额外任务；RAF仅作未执行任务的兜底。当前Game/Scene原2例再次通过，新增4例任务准入/不提前提交/owner资源设备失效通过。'
    '第二版完整普通A/B各4200绘制47.7131→51.9385回调/s（+8.86%），新画面46.5468→51.8520/s（+11.40%）；201次提交全部来自准备任务，6432前一帧姿态消费，最大帧龄3，最多1候选，零退休泄漏。'
    '第二版输入A1/B1各120样本P9598.5990→112.1998ms，仍绝对超预算，按合同停止B2/A2并拒绝采用。回执均值16.8076→13.3639ms，等待发布34.1879→47.2219ms，像素解码18.5327→22.3558ms；像素段P9531.2017→30.8341ms，但整体等待转到发布前。实际40次未来候选取消且停止后0。'
    '两版共4个完整绘制窗口均保留各12原负控和各11进程退休；新增分析11+12损坏负控通过。原cadence3例、新姿态/候选4例、任务边界4例、两次实际Game/Scene各2例、两版完整TS覆盖及12脚本208规则lint通过。'
    '保留构建非唯一锚点、旧输入器只允许3处修改的采样前失败、负控误选非预提交前置主信号、以及测试fixture共用input对象的失败；修正限定脚本/fixture，原断言不删除，不重采失败性能窗口。'
    '两候选均因输入预算失败而不合入，普通发布/60Hz资格仍NOT_RUN，N08-02保持IMPLEMENTING。'
)
remaining=(
    '已经实测证明单候选姿态预提交可将普通绘制从约47.9提升至58.5/s（准备任务版51.9/s），但两版输入P95分别110.73/112.20ms，均拒绝采用，不能以FPS替代输入验收。'
    '下一步优先区分未来姿态的真实依赖失效与全局输入修订：当前每次inputRevision变化都丢弃未来候选，两个输入窗口实际取消30/40次，发布等待或像素获取随后增大；这仍是待验证因果，不能直接宣称唯一瓶颈。'
    '检查是否能在原最大采样帧龄/动作或绑定修订/资源版本/owner与设备边界内保留合法已提交姿态，同时继续替换整帧的输入反馈快照。若改变未来候选的input修订策略，须先冻结新语义和失败基线，补真实姿态输入响应及当前帧替换负控，绝不允许陈旧资源或未验证GPU输出。'
    '采用前仍须完成相关实际GPU失败/暂停/停止/设备/输入替换生命周期，新的完整普通窗口和120输入ABBA两B均<=100ms且相对基线不退步；不得重采原失败候选求通过。'
    '生产保持当前约47次新画面/s和原先已通过的输入路径；没有稳定60Hz声明。Player、多DPI/档位、长期及整体资格尚未完成，听音和管理员堆采样保持既定暂缓，不再请求人工闪烁确认。'
)
record=dict(identity='n08-pose-lead-progress/1',status='TWO_POSE_PIPELINES_IMPROVE_THROUGHPUT_BUT_FAIL_INPUT_BUDGET',
    createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),summary=summary,next=remaining,ordinaryAdopted=False,
    qualification='NOT_RUN',gates=gates,hashes=hashes,sourceAndPlanSnapshots=snapshots,
    rejectedInputSequences=[dict(variant='immediate-after-main-fence',completed=['A1','B1'],notRun=['B2','A2']),dict(variant='existing-preparation-task',completed=['A1','B1'],notRun=['B2','A2'])])
path=out/'result.json';path.write_text(json.dumps(record,ensure_ascii=False,indent=2),encoding='utf-8')
plan_path=root/'docs/development/ENGINE-PLAN.json';plan=read(plan_path)
task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
task['evidence'].append(path.relative_to(root).as_posix());task['implementation']['completed'].append(summary);task['implementation']['remaining'][0]=remaining
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps(dict(result=str(path),bindings=len(hashes))))
