"""Keep the current matrix outcome and all rejected experiments addressable."""
import hashlib
import json
from pathlib import Path
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))


def sha(p):
    with Path(p).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


matrix_path, integration_path = [Path(p).resolve() for p in sys.argv[1:3]]
matrix, integration = read(matrix_path), read(integration_path)
assert matrix['identity'] == 'engine-studio-startup-memory-matrix/1'
assert matrix['status'] in ['PASS_SCOPED_MEMORY_CHECKS', 'INCOMPLETE_OR_FAILED']
assert integration['identity'] == 'studio-card-clip-integration/1' and integration['status'] == 'INTEGRATED_STUDIO_NUMERIC_PENDING'
for p, h in integration['hashes'].items():
    assert sha(p) == h, p
assert matrix['hashes'][integration['candidate']] == sha(integration['candidate'])
windows = []
for window in matrix['windows']:
    collection, numeric = window['collected'], window['numeric']
    root = Path(collection['directory'])
    timeline_path = root/'timeline/final.json'
    timeline = read(timeline_path) if timeline_path.exists() else None
    actor_path = root/'workbench-result.json'
    actor = read(actor_path) if actor_path.exists() else None
    windows.append(dict(repetition=collection['repetition'], collectionStatus=collection['status'],
        collectionFailure=collection.get('failure'), numericStatus=numeric['status'], numeric=numeric.get('numeric'),
        actorStatus=(actor or {}).get('status'), actorFailure=(actor or {}).get('failure'), actorCycles=(actor or {}).get('cycles'),
        timeline=str(timeline_path), timelineStatus=(timeline or {}).get('status'), completeSamples=(timeline or {}).get('completeSamples'),
        coverage=(timeline or {}).get('coverage')))
out = Path(tempfile.mkdtemp(prefix='studio-card-clip-progress-', dir=ROOT/'artifacts/engine-product/N08'))/'result.json'
result = dict(identity='studio-card-clip-progress/1', status='INTEGRATED_NUMERIC_RECORDED', qualification='NOT_RUN',
    matrix=str(matrix_path), integration=str(integration_path), matrixStatus=matrix['status'], matrixFailure=matrix.get('failure'),
    notRunRepetitions=matrix['notRunRepetitions'], environmentStable=matrix['environmentStable'], changedInputs=matrix['changedInputs'],
    windows=windows, fullWindowsPassed=sum(w['numericStatus'] == 'PASS_SCOPED_MEMORY_CHECKS' for w in windows),
    hashes={str(p): sha(p) for p in [matrix_path, integration_path, Path(__file__).resolve()]},
    limitations=['Original fixed work, budgets and first-failure stop remain; no pooling of windows or retry of unchanged code.',
        'This records implementation and measurement. Only the full acceptance verifier may complete N08-01.',
        'Rounded-clip removal is proven, but is not an exact OS-private-byte attribution. Previous preparation, visual and numerical failures remain preserved.'])
out.write_text(json.dumps(result, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
plan_path = ROOT/'docs/development/ENGINE-PLAN.json'
plan = read(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-01')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
task['evidence'] = list(dict.fromkeys(task['evidence'] + [out.relative_to(ROOT).as_posix(), integration_path.relative_to(ROOT).as_posix(), 'docs/development/contracts/N08-STUDIO-CARD-CLIP-INTEGRATION.json']))
task['implementation']['completed'].append('运行指标卡改用矩形绘制裁剪，保留原布局/绘制隔离：普通入口三 DPI 全窗 RGBA 与几何完全一致，Chromium 命令中四个 clipRRect 替换为四个 clipRect、八次文字绘制不变。新构建无 CSS 注入验证四卡实际样式，3 生命周期/360 帧/6 像素对照/audio32/40 原断言/200ms 延迟观察及回收通过，UI 合同与观察等价通过；只改 styles.css，355 编译文件不变。原语法准备失败和 DOM.enable 启动顺序失败均保留。')
task['implementation']['remaining'].append('矩形裁剪候选的完整矩阵状态 '+matrix['status']+'，运行 '+str(len(windows))+' 窗、范围内通过 '+str(result['fullWindowsPassed'])+' 窗，未运行 '+str(matrix['notRunRepetitions'])+'；实际失败、峰值、增长与采样见 '+out.relative_to(ROOT).as_posix()+'。未经完整验收不得计作 N08-01 完成。')
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
print(json.dumps(dict(result=str(out), status=result['status'], matrixStatus=result['matrixStatus'])))
