"""Record bounded canvas reuse and its actual terminal numeric matrix."""
import hashlib
import json
from pathlib import Path
import sys
import tempfile

ROOT=Path(__file__).resolve().parents[2]
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))


def sha(p):
    with Path(p).open('rb') as stream:
        return hashlib.file_digest(stream,'sha256').hexdigest()


matrix_path,integration_path=[Path(p).resolve() for p in sys.argv[1:3]]
matrix,integration=read(matrix_path),read(integration_path)
assert matrix['identity']=='engine-studio-startup-memory-matrix/1'
assert matrix['status'] in ['PASS_SCOPED_MEMORY_CHECKS','INCOMPLETE_OR_FAILED']
assert integration['identity']=='ui-canvas-pool-integration/1' and integration['status']=='INTEGRATED_STUDIO_NUMERIC_PENDING'
for p,h in integration['hashes'].items():assert sha(p)==h,p
assert matrix['hashes'][integration['candidate']]==sha(integration['candidate'])
windows=[]
for window in matrix['windows']:
    collection,numeric=window['collected'],window['numeric'];root=Path(collection['directory'])
    timeline_path,actor_path=root/'timeline/final.json',root/'workbench-result.json'
    timeline=read(timeline_path) if timeline_path.exists() else {}
    actor=read(actor_path) if actor_path.exists() else {}
    windows.append(dict(repetition=collection['repetition'],collectionStatus=collection['status'],collectionFailure=collection.get('failure'),
        numericStatus=numeric['status'],numeric=numeric.get('numeric'),actorStatus=actor.get('status'),actorFailure=actor.get('failure'),
        actorCycles=actor.get('cycles'),timeline=str(timeline_path),timelineStatus=timeline.get('status'),completeSamples=timeline.get('completeSamples'),coverage=timeline.get('coverage')))
negative=ROOT/'artifacts/engine-product/N08/canvas-pool-acceptance-negative-9afnj0xj/result.json'
assert read(negative)['status']=='PASS_REJECTED_FAILED_MATRIX'
out=Path(tempfile.mkdtemp(prefix='ui-canvas-pool-progress-',dir=ROOT/'artifacts/engine-product/N08'))/'result.json'
result=dict(identity='ui-canvas-pool-progress/1',status='INTEGRATED_NUMERIC_RECORDED',qualification='NOT_RUN',matrix=str(matrix_path),integration=str(integration_path),
    matrixStatus=matrix['status'],matrixFailure=matrix.get('failure'),notRunRepetitions=matrix['notRunRepetitions'],environmentStable=matrix['environmentStable'],changedInputs=matrix['changedInputs'],
    windows=windows,fullWindowsPassed=sum(w['numericStatus']=='PASS_SCOPED_MEMORY_CHECKS' for w in windows),neutralCreated=integration['neutralCreated'],ordinaryContexts=integration['ordinaryContexts'],
    actualOrdinaryCoverage=dict(textRows=20,semanticNodes=24,audioSources=32,originalAssertions=40),separateSurfaceCaseNodes=200,
    negativeControl=str(negative),preservedFailures=integration['preservedFailures'],hashes={str(p):sha(p) for p in [matrix_path,integration_path,negative,Path(__file__).resolve()]},
    limitations=['Original work, budgets, first-failure stop, 100ms coverage and all failures preserved; no favorable retry or pooling of numeric windows; only the frozen product empty-canvas pool is new.',
        'Only the complete acceptance verifier may complete N08-01. Canvas/context reuse counts and zero dimensions are not OS-private-byte accounting; CPU/GPU/latency qualification remains N08-02.',
        'Actual listening remains deferred by the owner.'])
out.write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
plan_path=ROOT/'docs/development/ENGINE-PLAN.json';plan=read(plan_path)
task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-01')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
task['evidence']=list(dict.fromkeys(task['evidence']+[out.relative_to(ROOT).as_posix(),integration_path.relative_to(ROOT).as_posix(),
    'docs/development/contracts/N08-UI-CANVAS-POOL.json','docs/development/contracts/N08-UI-CANVAS-POOL-QUALIFICATION.json',negative.relative_to(ROOT).as_posix()]))
task['implementation']['completed'].append('游戏 UI 增加按 Document 管理的空画布池：至多 64 个闲置默认 2D 上下文，归还时尺寸归零、清除样式与项目属性；失败准备、上下文丢失和跨文档对象不复用。9 生命周期中立对照创建量从 144 降为 16，27 组像素/DOM 完全一致；原容量 3 项、尺寸/失败原子性 5 项、绘制 4 项及新增 4 项通过。实际普通入口 3 生命周期保留同一批 44 个画布/上下文，停止后全部像素尺寸归零；360 帧/6 对照/40 原断言/audio32/退出通过。仅 surface 实现与新池模块改变，356 编译文件不变。')
task['implementation']['remaining'].append('空画布池候选完整矩阵 '+matrix['status']+'：已运行 '+str(len(windows))+' 窗，范围内通过 '+str(result['fullWindowsPassed'])+' 窗，未运行 '+str(matrix['notRunRepetitions'])+'；实际峰值、增长和覆盖见 '+out.relative_to(ROOT).as_posix()+'，仍须完整验收器判定。')
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(result=str(out),status=result['status'],matrixStatus=matrix['status'])))
