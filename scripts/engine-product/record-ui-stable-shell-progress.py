"""Record the integrated correction and actual matrix outcome without acceptance."""
import hashlib
import json
from pathlib import Path
import sys
import tempfile

ROOT=Path(__file__).resolve().parents[2]
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))
cache={};hashes={}
def sha(p):
    p=str(Path(p).resolve())
    if p not in cache:
        with Path(p).open('rb') as stream:cache[p]=hashlib.file_digest(stream,'sha256').hexdigest()
    return cache[p]
def bind(p):
    p=Path(p).resolve();hashes[str(p)]=sha(p);return read(p)
integration_path=ROOT/'artifacts/engine-product/N08/ui-stable-shell-integration-8ugnq0iu/result.json'
integration=bind(integration_path);assert integration['status']=='INTEGRATED_STUDIO_NUMERIC_PENDING'
progress_path=Path(sys.argv[1]).resolve();progress=bind(progress_path);matrix=bind(progress['matrix'])
assert progress['identity']=='engine-studio-startup-memory-progress/1'
assert matrix['changedInputs']==[] and progress['matrixStatus']==matrix['status']
for r in [integration,progress]:
    for p,h in r['hashes'].items():assert sha(p)==h,p;hashes[str(Path(p).resolve())]=h
assert matrix['hashes'][integration['candidate']]==sha(integration['candidate'])
passed=sum(w.get('numeric')=='PASS_SCOPED_MEMORY_CHECKS' for w in progress['windows'])
preserved=[]
for name in ['summary-paint-method-yb7w359q/failure.json','summary-layer-method-o2ejosp3/failure.json']:
    path=ROOT/'artifacts/engine-product/N08'/name;r=bind(path)
    assert r['status']=='PREPARATION_FAILED_NO_WORKLOAD';assert sha(r['snapshot'])==r['sha256'];hashes[r['snapshot']]=r['sha256']
    preserved.append(str(path))
hashes[str(Path(__file__).resolve())]=sha(__file__)
out=Path(tempfile.mkdtemp(prefix='ui-stable-shell-progress-',dir=ROOT/'artifacts/engine-product/N08'))/'result.json'
result=dict(identity='ui-stable-shell-progress/1',status='INTEGRATED_NUMERIC_RECORDED',qualification='NOT_RUN',integration=str(integration_path),progress=str(progress_path),matrix=progress['matrix'],matrixStatus=matrix['status'],
    windows=progress['windows'],scopedPasses=passed,notRunRepetitions=matrix['notRunRepetitions'],preservedPreparationFailures=preserved,
    historicalCssExperiments=integration['rejectedCssExperiments'],hashes=hashes,
    limitations=['Current real ordinary-entry correction; matrix outcome remains exactly as collected, with prior numeric and diagnostic failures preserved.',
    'This progress record is not N08 acceptance. Native control scope, reference policy, all failure/skip identities and all three whole-window outcomes still govern acceptance.'])
out.write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf8')
plan_path=ROOT/'docs/development/ENGINE-PLAN.json';plan=read(plan_path)
task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-01')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
task['evidence']=list(dict.fromkeys(task['evidence']+[out.relative_to(ROOT).as_posix(),integration_path.relative_to(ROOT).as_posix(),'docs/development/contracts/N08-UI-STABLE-SHELL.json','docs/development/contracts/N08-UI-STABLE-SHELL-QUALIFICATION.json']))
prefix='游戏 UI 稳定 DOM 已进入普通入口：'
task['implementation']['completed']=[s for s in task['implementation']['completed'] if not s.startswith(prefix)]+[prefix+'实际绘制追踪确认每次叶更新都会拆换语义节点与填充节点。现仅交换准备完成的画布，保留语义 DOM；真实 Electron 11 组像素/几何/焦点/显示/裁剪/DPI 对照、无普通增量拆挂、准备失败和 200 节点双缓冲检查通过，原 3 容量/5 尺寸回归及普通入口 3 生命周期/360 帧/6 像素对照与延迟异步观察均通过。两种 CSS 隔离试验因重绘未消除且像素变化被拒绝，未进入产品。']
task['implementation']['remaining']=[s for s in task['implementation']['remaining'] if not s.startswith('GPU 绘制路径的') and not s.startswith('稳定 DOM 候选')]
task['implementation']['remaining'].append(f'稳定 DOM 候选的原预算矩阵状态 {matrix["status"]}：运行 {len(progress["windows"])} 窗，范围内数值通过 {passed} 窗，未运行 {matrix["notRunRepetitions"]}。实际窗口、峰值、增长、采样或功能错误见 {out.relative_to(ROOT).as_posix()}；不得抹去旧失败或将少量功能对照当作整体内存验收。SkPath/ServicePaintCache 的样本仍不能视为全部 OS 私有提交。')
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(result=str(out),matrixStatus=matrix['status'],windows=len(progress['windows']),scopedPasses=passed)))
