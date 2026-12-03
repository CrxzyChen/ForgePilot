"""Capture the accepted ordinary baseline before the owner-approved service work."""
import hashlib
import json
import shutil
import tempfile
from pathlib import Path

root = Path(__file__).resolve().parents[2]
contract_path = root / 'docs/development/contracts/N08-SERVICE-AUTONOMY.json'
assert not contract_path.exists(), 'Frozen contract already exists; do not overwrite'
base = Path(tempfile.mkdtemp(prefix='service-autonomy-', dir=root/'artifacts/engine-product/N08'))
paths = list((root/'crates/player/src').glob('*.rs')) + [root/p for p in (
    'docs/development/ENGINE-PLAN.json', 'docs/development/ENGINE-DEVELOPMENT.md',
    'docs/architecture/0032-asynchronous-game-host-services.md')]
records = {}
for src in paths:
    name = src.relative_to(root).as_posix()
    dst = base/'before'/name
    dst.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(src, dst)
    records[name] = hashlib.sha256(src.read_bytes()).hexdigest()
prior = 'artifacts/engine-product/N08/host-services-verification-be1yu7zp/direct-visual-complete-acceptance.json'
contract = {
    'identity': 'n08-service-autonomy/1', 'date': '2026-10-23',
    'status': 'FROZEN_BEFORE_IMPLEMENTATION',
    'baseline': {'snapshot': base.relative_to(root).as_posix()+'/baseline.json',
                 'evidence': prior, 'sha256': hashlib.sha256((root/prior).read_bytes()).hexdigest()},
    'stages': [
        {'id': 'audio-direct', 'status': 'NOT_IMPLEMENTED', 'scope': 'Simulation publishes bounded ordered audio deliveries to the existing audio service owner; window sends lifecycle controls, never polls/transfers ordinary Tick audio or advances its clock.'},
        {'id': 'display-projection', 'status': 'NOT_IMPLEMENTED', 'scope': 'PresentationPreparer owns derived object/light/camera/visual-LOD caches; simulation captures owned versioned deltas, not live ECS references. Ordered delta application precedes complete-state coalescing.'},
        {'id': 'load-preparation', 'status': 'NOT_IMPLEMENTED', 'scope': 'Background reads/decoding and detached preparation for load/scene replacement; simulation retains world construction/installation and ordered replacement admission where live VM/world ownership is required.'}
    ],
    'invariants': [
        'No new per-Tick process boundary, global coordinator, whole-world copying, or simulator wait for render/audio completion.',
        'Semantic IDs, selected SDK, VM isolation, authoritative Tick order, component validation and existing failure quarantine remain.',
        'Audio admission validates contiguous identity and preserves existing reliable delivery receipts; no event is silently coalesced or dropped. Clock advancement follows audio-consumed Tick, never a newer window Tick.',
        'Existing audio device owner executes audio admission outside the window and simulation callbacks. Keep bounded slots/bytes, explicit overflow/failure, device timeout and real retirement.',
        'Pause, overload, resume, restore, projection refresh, close and cancellation have explicit fences. No late result may reactivate a retired world/device.',
        'World replacement uses a reliable audio reset and lifecycle release; initial/reset resources are versioned and validated, never a fallback to legacy SDK.',
        'Visual projection consumes independent versioned delta inputs including deletions and resource changes. Delta loss is an error, complete display states may coalesce.',
        'Save format, capture/receipt Tick, same-slot order, world restore and external-I/O failure semantics remain explicit; no claim of solver or I/O rollback from component rollback.',
        'Freeze each stage implementation detail before its edits; verify ordinary Player and Studio, input, lifecycle, audio output and frame cadence. Prior success is baseline only.'
    ],
    'verification': {'audio': 'NOT_RUN', 'projection': 'NOT_RUN', 'load': 'NOT_RUN',
        'ordinaryPlayerStudio': 'NOT_RUN', 'inputAndLifecycle': 'NOT_RUN',
        'stable60Hz': 'NOT_QUALIFIED', 'fullMatrixAndSixtyMinutes': 'NOT_RUN',
        'physicalInputToPhoton': 'NOT_RUN', 'listening': 'OWNER_DEFERRED'},
    'preservedFailures': 'Prior frozen failures and ignores remain; baseline present-gap P95 18.808/18.364ms does not qualify stable60Hz. Legacy hostAdmissionMs zero is not zero UI/context CPU.'
}
(base/'baseline.json').write_text(json.dumps({'sources':records,'contract':contract},ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
contract_path.write_text(json.dumps(contract,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
path=root/'docs/development/ENGINE-PLAN.json'
plan=json.loads(path.read_text(encoding='utf-8'))
impl=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')['implementation']
impl['status']='SERVICE_AUTONOMY_IMPLEMENTING'
impl['serviceAutonomy']={'status':'IMPLEMENTING','contract':contract_path.relative_to(root).as_posix(),
    'baseline':contract['baseline'],'stages':contract['stages'],'verification':contract['verification']}
impl['remaining'].insert(0,'2026-10-23 已授权顺序：音频命令直达现有音频所有者 → 展示转换/相机绘制参数/视觉LOD移交展示准备 → 读档与场景后台准备。每阶段普通两端输入、生命周期、帧率验证后登记；既有资源/UI服务按测量完善，不重复建立。')
plan['goalService'].update(currentStatus='active',observedServiceStatus='active',observedAt='2026-10-23',
    observationSource='create_goal: owner-approved service autonomy within engine-product-development/1',
    immediateDeliverable='N08-02 service autonomy: audio direct, detached display projection, background load preparation, ordinary validation')
plan['architectureRevision']['serviceAutonomy']={'authorizedAt':'2026-10-23','sequence':['audio-direct','display-projection','load-preparation'],'status':'IMPLEMENTING'}
path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
with (root/'docs/development/ENGINE-DEVELOPMENT.md').open('a',encoding='utf-8') as f:
    f.write('\n## 2026-10-23 服务职责进一步收敛（已授权，实施中）\n\n按 `contracts/N08-SERVICE-AUTONOMY.json` 依次实施：音频命令直达现有音频所有者；展示转换、相机绘制参数及视觉 LOD 迁入展示准备；读档/场景加载的可分离读取与准备后台化。模拟保留玩法决策、顺序提交、必要捕获和世界安装，窗口保留输入/交互与生命周期协调。资源与 UI 已有服务按实测完善，不以每项新增线程代替所有权划分。\n\n前三项目前均未完成；此前音频独立分流只代表不等待视觉准备，不代表绕过窗口。每步保留身份、容量、可靠事件、取消和失败处理，接入普通 Studio/Player 后验证输入、生命周期与帧率。新阶段验收均 NOT_RUN；稳定60Hz NOT_QUALIFIED，听音 OWNER_DEFERRED。既有通过与失败证据作为基线保留。\n')
print(json.dumps({'status':'FROZEN','baseline':str(base)},ensure_ascii=False))
