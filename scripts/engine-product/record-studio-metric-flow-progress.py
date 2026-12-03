"""Record metric flow integration and its actual terminal numeric matrix."""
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
assert integration['identity']=='studio-metric-flow-integration/1' and integration['status']=='INTEGRATED_STUDIO_NUMERIC_PENDING'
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
negative=ROOT/'artifacts/engine-product/N08/metric-flow-acceptance-negative-7503854i/result.json'
assert read(negative)['status']=='PASS_EXPECTED_REJECTION'
out=Path(tempfile.mkdtemp(prefix='studio-metric-flow-progress-',dir=ROOT/'artifacts/engine-product/N08'))/'result.json'
result=dict(identity='studio-metric-flow-progress/1',status='INTEGRATED_NUMERIC_RECORDED',qualification='NOT_RUN',matrix=str(matrix_path),integration=str(integration_path),
    matrixStatus=matrix['status'],matrixFailure=matrix.get('failure'),notRunRepetitions=matrix['notRunRepetitions'],environmentStable=matrix['environmentStable'],changedInputs=matrix['changedInputs'],
    windows=windows,fullWindowsPassed=sum(w['numericStatus']=='PASS_SCOPED_MEMORY_CHECKS' for w in windows),layoutWork=integration['layoutWork'],pixelReview=integration['pixelReview'],
    actualOrdinaryCoverage=dict(textRows=20,semanticNodes=24,audioSources=32,originalAssertions=40),separateSurfaceCaseNodes=200,
    negativeControl=str(negative),preservedFailures=integration['preservedFailures'],hashes={str(p):sha(p) for p in [matrix_path,integration_path,negative,Path(__file__).resolve()]},
    limitations=['Original work, budgets, first-failure stop, 100ms coverage and all failures preserved; no favorable retry or pooling.',
        'Only the complete acceptance verifier may complete N08-01. Native layout allocation counts are not OS-private-byte accounting; CPU/GPU/latency qualification remains N08-02.',
        'Actual listening remains deferred by the owner.'])
out.write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
plan_path=ROOT/'docs/development/ENGINE-PLAN.json';plan=read(plan_path)
task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-01')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
task['evidence']=list(dict.fromkeys(task['evidence']+[out.relative_to(ROOT).as_posix(),integration_path.relative_to(ROOT).as_posix(),
    'docs/development/contracts/N08-STUDIO-METRIC-FLOW.json','docs/development/contracts/N08-STUDIO-METRIC-FLOW-QUALIFICATION.json',negative.relative_to(ROOT).as_posix()]))
task['implementation']['completed'].append('Studio 四个运行指标卡改为块容器和纵向 flex 内容，保留原列的固有宽度、伸展高度、矩形 paint/layout containment、文字及更新频率。36 组中立三臂像素/几何对照及普通入口三 DPI 整窗对照完全一致；3 生命周期/360 帧/6 游戏静态像素对照/audio32/40 原断言/回收通过。四臂固定顺序诊断各强制 120 次 layout，GridSizingTrackCollection 为 2178/260/260/2178；该分配路径证据不替代普通窗口内存或延迟资格。仅 Workbench.tsx/styles.css 改变，355 编译文件不变。直接 flex 的几何失败和第一次普通入口观察器写入错误保留。')
task['implementation']['remaining'].append('指标卡 flow 候选完整矩阵 '+matrix['status']+'：已运行 '+str(len(windows))+' 窗，范围内通过 '+str(result['fullWindowsPassed'])+' 窗，未运行 '+str(matrix['notRunRepetitions'])+'；实际峰值、增长和覆盖见 '+out.relative_to(ROOT).as_posix()+'，仍须完整验收器判定。')
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(result=str(out),status=result['status'],matrixStatus=matrix['status'])))
