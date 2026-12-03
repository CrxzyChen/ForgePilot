"""Record actual coverage, rejected broader raster change and terminal matrix."""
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
assert integration['identity']=='ui-glyph-raster-integration/1' and integration['status']=='INTEGRATED_STUDIO_NUMERIC_PENDING'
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
negative=ROOT/'artifacts/engine-product/N08/glyph-raster-acceptance-negative-8zbtys2q/result.json'
assert read(negative)['status']=='PASS_EXPECTED_REJECTION'
out=Path(tempfile.mkdtemp(prefix='ui-glyph-raster-progress-',dir=ROOT/'artifacts/engine-product/N08'))/'result.json'
result=dict(identity='ui-glyph-raster-progress/1',status='INTEGRATED_NUMERIC_RECORDED',qualification='NOT_RUN',matrix=str(matrix_path),integration=str(integration_path),
    matrixStatus=matrix['status'],matrixFailure=matrix.get('failure'),notRunRepetitions=matrix['notRunRepetitions'],environmentStable=matrix['environmentStable'],changedInputs=matrix['changedInputs'],
    windows=windows,fullWindowsPassed=sum(w['numericStatus']=='PASS_SCOPED_MEMORY_CHECKS' for w in windows),providerResources=integration['providerResources'],
    actualOrdinaryCoverage=dict(textRows=20,semanticNodes=24,audioSources=32,originalAssertions=40),separateSurfaceCaseNodes=200,
    negativeControl=str(negative),preservedFailures=integration['preservedFailures'],hashes={str(p):sha(p) for p in [matrix_path,integration_path,negative,Path(__file__).resolve()]},
    limitations=['Original work, budgets, first-failure stop, 100ms coverage and all failures preserved; no favorable retry or pooling.',
        'Only the complete acceptance verifier may complete N08-01. GPU providers are not OS-private-byte accounting; CPU/GPU/latency qualification remains N08-02.',
        'Actual listening remains deferred by the owner.'])
out.write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
plan_path=ROOT/'docs/development/ENGINE-PLAN.json';plan=read(plan_path)
task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-01')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
task['evidence']=list(dict.fromkeys(task['evidence']+[out.relative_to(ROOT).as_posix(),integration_path.relative_to(ROOT).as_posix(),
    'docs/development/contracts/N08-UI-GLYPH-RASTER.json','docs/development/contracts/N08-UI-GLYPH-RASTER-QUALIFICATION.json',negative.relative_to(ROOT).as_posix()]))
task['implementation']['completed'].append('字形缓存暂存 OffscreenCanvas 请求 CPU 栅格化，HTML 文字/图片画布保持原路径：14 个含中文/ASCII/数字的语义与像素状态、24 组图片像素、失败原子性、200 节点暂存、3 存储/5 缩放检查通过。普通入口 3 生命周期/360 帧/6 静态像素对照/audio32/40 原断言/延迟写入/回收通过；六组资源转储观察运行中 CanvasResourceRaster 49/49/50、停止后均为 0。仅一个字形源文件改变，356 编译文件不变。扩展到 HTML 文字画布的前案因三 DPI 实际像素回归被拒绝，两个观察器分类/数量错误和准备失败保留。')
task['implementation']['completed'].append('核实原普通入口夹具实际覆盖为 20 文字行/24 UI 节点，而继承的 UI200 标签不准确；原断言和负载未减少。200 节点来自独立 surface 检查，不能作为普通入口的节点数。')
task['implementation']['remaining'].append('字形 CPU 栅格候选完整矩阵 '+matrix['status']+'：已运行 '+str(len(windows))+' 窗，范围内通过 '+str(result['fullWindowsPassed'])+' 窗，未运行 '+str(matrix['notRunRepetitions'])+'；实际峰值、增长和覆盖见 '+out.relative_to(ROOT).as_posix()+'，仍须完整验收器判定。')
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(result=str(out),status=result['status'],matrixStatus=matrix['status'])))
