"""Record the owner's architecture direction without promoting runtime acceptance."""
import hashlib
import json
from pathlib import Path
import shutil
import tempfile

root = Path.cwd()
path = root / 'docs/development/ENGINE-PLAN.json'
plan = json.loads(path.read_text(encoding='utf-8'))
assert plan['identity'] == 'engine-product-development/1'
milestone = next(m for m in plan['milestones'] if m['id'] == 'N08')
assert not any(t['id'] == 'N08-04' for t in milestone['tasks'])
out = Path(tempfile.mkdtemp(prefix='shared-native-plan-', dir=root/'artifacts/engine-product/N08'))
before = {}
for name in ['ENGINE-PLAN.json', 'ENGINE-CHECKLIST.md', 'ENGINE-DEVELOPMENT.md']:
    source = root/'docs/development'/name
    target = out/name
    shutil.copyfile(source, target)
    before[str(target)] = hashlib.sha256(target.read_bytes()).hexdigest()

def task(number, title, start, deliverables, criteria):
    ident = f'N08-{number:02}'
    return dict(id=ident, title=title, status='IMPLEMENTING' if number == 4 else 'NOT_STARTED',
                startingPoint=start,
                entryPoints=['crates/player/src/main.rs', 'crates/engine-runtime',
                             'studio/runtime-host', 'studio/presentation', 'scripts/engine-product'],
                deliverables=deliverables,
                acceptance=[dict(id=f'{ident}-A{i}', criterion=c, status='NOT_RUN', evidence=[])
                            for i,c in enumerate(criteria, 1)], evidence=[])

new = [
    task(4, '原生 Player 与 Studio 同负载对照',
         '两端已有普通入口；历史不同窗口、观察边界和功能覆盖不能直接证明原生收益。',
         ['冻结同源内容、输入、画质、设备、窗口和采样方法', '两端实际功能覆盖及相邻运行的基线、差异归因和重构决策'],
         ['同一中立 mixed 源、种子、SDK、角色/部件/资源、1280×720 DPI1，逐项核验两端实际功能交付；缺失项不伪报同负载',
          '顺序采集 Player 与 Studio 普通入口，分别报告 Tick、展示间隔、CPU/GPU/呈现边界、积压及正常退出；保留失败与原始记录',
          '对照结论绑定当前源与产物并确定 N08-05/06 改造边界；基线不要求先通过最终性能资格']),
    task(5, '共享原生游戏宿主普通入口集成',
         '复用 ai-game-runtime 与 Player 原生窗口/资源/呈现；依据 N08-04 对照决定接线和缺失能力补齐。',
         ['Studio 运行预览与独立 Player 共用原生宿主，先独立窗口', '冻结控制协议、已提交 DTO、资源和会话所有权'],
         ['普通 Studio 启动与独立 Player 执行同一运行内容和已验证呈现能力；无每 Tick 编辑器往返依赖',
          '输入焦点、暂停/单步/恢复、停止/重启/换场景、失败会话和旧结果失效通过实际入口验证',
          '可靠音频/存档回执完整，资源及子进程正常回收；Player 不访问活 world，不引入第二运行库或 SDK']),
    task(6, '关键运行与呈现链路重构',
         '按 N08-04 实测瓶颈施工；已有自主 Tick 保留，未采用候选和原过载失败不自动清除。',
         ['明确提交/消费/呈现/回收边界及有界流水线', '减少重复姿态、数据转换和不必要等待，普通路径接入'],
         ['冻结阶段依赖后验证权威顺序、根运动/事件/命中语义及视觉姿态等价性；移交不改变玩法',
          '实际输入因果、帧龄、队列容量、取消/换场景/设备失效和失败处理通过；可靠事件不被展示合并丢失',
          '普通路径实测证明关键等待或重复工作减少且无行为退化；不以纯函数测试或候选诊断代替集成'])
]
idx = next(i for i,t in enumerate(milestone['tasks']) if t['id'] == 'N08-02')
milestone['tasks'][idx:idx] = new
qualification = next(t for t in milestone['tasks'] if t['id']=='N08-02')
qualification['implementation']['remaining'] = [
    '2026-10-21 负责人授权 ADR 0030：先 N08-04 同负载对照，再 N08-05 共享原生宿主普通入口、N08-06 关键链路重构，最后本项资格及 N08-03 长时验收。',
    '保留原有全部完成记录、失败、预算和未采用候选；原122.267635ms过载未解决，短时健康窗口不能清除。',
    '完整帧P95≤16.7ms、输入到可见P95≤100ms与持续60Hz分别验收，CPU/GPU/物理显示界限不混用；N06听音和N08-01堆采样暂缓保持。'
]
plan['architectureRevision'] = dict(date='2026-10-21', decision='docs/architecture/0030-shared-native-game-host.md',
    currentTask='N08-04', sequence=['N08-04','N08-05','N08-06','N08-02','N08-03'],
    authorization='Owner requested shared native host, same-load comparison first, then runtime/presentation refactor and qualification.',
    priorEvidence='Preserved; no performance acceptance promoted.')
path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
spec = root/'docs/development/ENGINE-DEVELOPMENT.md'
text = spec.read_text(encoding='utf-8')
addition = '''
## 2026-10-21 共享原生宿主实施修订

负责人已授权 [ADR 0030：共享原生游戏宿主](../architecture/0030-shared-native-game-host.md)。当前优先执行 N08-04 → N08-05 → N08-06 → N08-02 → N08-03；既有未完成听音和权限项保持暂缓，其他阶段与历史失败不重置。

先冻结并完成 Player/Studio 同源、同规模、同画质、同输入和实际功能覆盖的普通入口对照，再集成共享原生宿主（先独立窗口），随后缩短实测运行/呈现关键链路，最后验证输入、生命周期、持续 60Hz 与长时资源稳定。基线失败是施工依据，无需先通过最终性能预算；功能缺口必须显式补齐，不能以减载取得对照收益。

唯一运行库与 Game IR 权威不变。模拟独占世界，呈现消费完整提交；权威动画与纯视觉姿态分开。有界展示状态、可靠事件和版本化资源分别治理；一般 GPU 完成、编辑器观察与诊断整理不进入下一 Tick 必等链路，必要校验、背压和失败会话保留。目标共用原生资源/呈现实现，实际接线通过后才记为交付；不将已有目录或候选测试视为集成。

下文既有模块范围、预算和资格继续有效；此次修订不宣称稳定 60Hz，不覆盖旧失败，不新增安装或发布授权。

'''
pos = text.find('\n## ')
assert pos > 0
spec.write_text(text[:pos]+'\n'+addition+text[pos:],encoding='utf-8')
record = dict(identity='n08-shared-native-plan/1',status='PLAN_UPDATED_NOT_RUNTIME_ACCEPTED',
              before=before,sequence=plan['architectureRevision']['sequence'],qualification='NOT_RUN')
(out/'result.json').write_text(json.dumps(record,ensure_ascii=False,indent=2),encoding='utf-8')
print(json.dumps(dict(result=str(out/'result.json')),ensure_ascii=False))
