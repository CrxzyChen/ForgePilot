"""Record the measured scheduling experiment without promoting a slower candidate."""
import datetime
import importlib.util
import json
import shutil
import sys
import tempfile
from pathlib import Path

root=Path.cwd();base=root/'artifacts/engine-product/N08'
spec=importlib.util.spec_from_file_location('shadow_analysis',root/'scripts/engine-product/analyze-shadow-overlap.py')
analysis=importlib.util.module_from_spec(spec);spec.loader.exec_module(analysis)
read,sha=analysis.read,analysis.sha
if len(sys.argv)==3 and sys.argv[1]=='verify':
    path=Path(sys.argv[2]).resolve();record=read(path)
    for p,digest in record['hashes'].items():assert sha(p)==digest,p
    text=(base/'shadow-overlap-planning.log').read_text(encoding='utf-8-sig')
    planning=json.JSONDecoder().raw_decode(text[text.index('{'):])[0]
    assert planning['status']=='PASS_PLAN_AND_ISOLATION'
    assert (planning['tasks'],planning['acceptance'],planning['accepted'])==(27,81,20)
    final=base/'shadow-overlap-final-verification.json';assert not final.exists()
    final.write_text(json.dumps(dict(identity='n08-shadow-overlap-final/1',status=record['status'],progress=str(path),
        progressSha256=sha(path),verifiedBindings=len(record['hashes']),summary=record['summary'],next=record['next'],
        planning=planning,qualification='NOT_RUN',ordinaryAdopted=False),ensure_ascii=False,indent=2),encoding='utf-8')
    print(json.dumps(dict(result=str(final),bindings=len(record['hashes']))));sys.exit(0)

out=Path(tempfile.mkdtemp(prefix='shadow-overlap-progress-',dir=base));aliases={};snapshots=[];hashes={}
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
prior=read(bind(base/'cadence-phases-final-verification.json'));bind(prior['progress'],prior['progressSha256'])
manifest=read(bind(base/'shadow-overlap-candidate-NnPenm/manifest.json'));bind(manifest['contract'],manifest['contractSha256'])
for row in manifest['sources']:bind(row['path'],row['originalSha256']);bind(row['candidate'],row['sha256'])
contract=read(manifest['contract'])
for row in contract['sources']:bind(row['snapshot'],row['sha256'])
gates=[]
def gate(path,cases):
    value=read(bind(path));assert value['status']=='PASS' and len(value['cases'])==cases
    assert all(c['status']=='PASS' for c in value['cases'])
    assert not value['failures'] and not value['skips'] and not value['changedInputs']
    verify(value['hashes']);verify(value['artifactHashes']);gates.append(str(path))
gate(root/'artifacts/engine-functional/N08/shadow-overlap/run-Jbg3ip/result.json',3)
gate(root/'artifacts/engine-functional/N08/shadow-overlap-picture/run-GFQiyg/result.json',2)
raws=[base/'studio-engine-profile-prepared-06nw1V/capture-aYFzzP/result.json',base/'studio-engine-profile-prepared-hFOWyi/capture-aSJvEj/result.json']
for raw in raws:
    matches=[p for p in (root/'artifacts/engine-functional/N08/shadow-overlap-window').glob('run-*/result.json') if str(raw.resolve()) in read(p).get('artifactHashes',{})]
    assert len(matches)==1;gate(matches[0],1)
measured=read(bind(base/'shadow-overlap-analysis.json'));verify(measured['bindings'])
for key,value in analysis.analyze(*map(read,raws)).items():assert measured[key]==value,key
assert measured['decision']=='REJECT_ORDINARY_BENEFIT' and len(measured['negativeControls'])==10
lint=read(bind(base/'shadow-overlap-lint.json'));assert not lint['diagnostics'] and lint['number_of_files']==6 and lint['number_of_rules']==208
types=read(bind(base/'shadow-overlap-types.log'));assert types['status']=='PASS'
for row in types['sources']:bind(row['candidate'],row['sha256'])
for directory in [root/'scripts/engine-product',base]:
    for path in directory.glob('*shadow-overlap*'):
        if path.is_file() and path.name!='shadow-overlap-record.log':bind(path)
assert sha(root/'studio/electron/renderer/EngineViewport.tsx')=='924cab24935117c5b5ca08a948f13231fcd0e8207dc5b592636672d8e7447c99'
summary=(
    '完成单动画候选的静态阴影准备重叠试验：原GPU提交后、首次挂起前计算不依赖新姿态的静态阴影行，动画行保留完整输出校验后处理，按原drawable顺序合并；不增加候选/轮询/任务，不提前提交阴影或主画面。'
    '原源码保持不变，完整TS覆盖类型检查通过、6文件208规则lint通过；3定向用例检查交错/隐藏/剔除/OBJ/多部件顺序、原资源失败、仅一次提交后回调、抛错/取消和无等待路径。'
    '当前真实Game/Scene2例通过：静态PNG完全相等、拾取、5200msidle、缩放/设备恢复、所有资源退休。'
    '完整普通1198对象A/B各4200绘制通过：600暖机后3600窗口47.8935→48.0104成功绘制/s（+0.244%），新画面47.0953→46.9168/s（-0.379%），原生提交两组均约59.999Hz。'
    '候选实际1052次提交后提前准备，1078300静态行全部被原顺序最终计划复用、无动画行提前缓存、无重复/遗留行；每次提前完成平均1.0385ms。'
    '两窗各12原负控、各11进程退休及分析10项损坏负控通过。工作重叠真实发生但未改善整窗瓶颈，按事前5%且新画面不退步门槛拒绝采用；不重采求通过、不运行后续输入ABBA。'
    '保留首次测试脚本require-yield lint失败及原文件，改用实际立即完成迭代器后定向检查通过；未改变候选。没有新生产性能收益或输入资格，N08-02仍IMPLEMENTING、验收NOT_RUN。'
)
remaining=(
    '新证据已排除角色相位错峰（-35%）和动画等待期间静态阴影准备（提前1.04ms但整窗仅+0.24%且新画面倒退）。保留当前生产基线，不能把这些局部结果算成60Hz进展。'
    '下一步转向单候选的动画输出与整帧准备之间的依赖边界：检查能否用已有已验证姿态继续准备当前帧，并为下一次刷新预先提交一个私有候选；必须先定义并验证采样Tick/最大姿态年龄、输入响应、资源版本/设备取消、事务失败及内存峰值，不能延后必需刷新或发布未验证输出。'
    '这不是增加同时在途的GPU动画候选，也不能重试已拒绝的双GPU候选、更多轮询、CPU请求/palette/bounds提前准备、整数栅格搬运或静态阴影重排；若无法满足原质量/失败合同，维持拒绝而非降低门槛。'
    '实际接入和完整普通窗口/input收益是采用前提；Player、多DPI/档位、长期及整体资格仍未完成，听音和管理员堆采样继续按原边界暂缓，不再请求人工闪烁确认。'
)
record=dict(identity='n08-shadow-overlap-progress/1',status='ACTUAL_STATIC_OVERLAP_MEASURED_CANDIDATE_REJECTED',
    createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),summary=summary,next=remaining,ordinaryAdopted=False,
    qualification='NOT_RUN',gates=gates,analysis=str(base/'shadow-overlap-analysis.json'),hashes=hashes,sourceAndPlanSnapshots=snapshots)
path=out/'result.json';path.write_text(json.dumps(record,ensure_ascii=False,indent=2),encoding='utf-8')
plan_path=root/'docs/development/ENGINE-PLAN.json';plan=read(plan_path)
task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
task['evidence'].append(path.relative_to(root).as_posix());task['implementation']['completed'].append(summary);task['implementation']['remaining'][0]=remaining
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps(dict(result=str(path),bindings=len(hashes))))
