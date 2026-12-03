"""Record implemented/targeted state without declaring ordinary acceptance."""
from pathlib import Path
import json,hashlib
root=Path(__file__).resolve().parents[2]
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
paths=['artifacts/engine-product/N08/immutable-mesh-checks-i3s8npir/result.json','artifacts/engine-product/N08/display-preparation-checks-zkxti0kl/result.json']
assert read(root/paths[0])['status']=='PASS_TARGETED_NOT_PERFORMANCE'
assert read(root/paths[1])['status']=='PASS_EXPLICIT_MIXED_EQUIVALENCE'
p=root/'docs/development/ENGINE-PLAN.json';plan=read(p)
service=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')['implementation']['serviceAutonomy']
stage=next(s for s in service['stages'] if s['id']=='load-preparation')
stage.update(status='IMPLEMENTED_TARGETED_VERIFIED',targetedEvidence=[dict(path=p,sha256=sha(root/p)) for p in paths],
    schedulingBoundaryContract='docs/development/contracts/N08-REPLACEMENT-SCHEDULE-WAIT.json',
    candidate='artifacts/engine-product/N08/host-services-verification-7zivz9gs/after',
    preservedScheduleFailure='artifacts/engine-product/N08/replacement-journey-load-HB2JjI/native-XrYpFP/schedule-wait-failure.json')
service['verification']['load']='TARGETED_PASS_ORDINARY_FINAL_CANDIDATE_PENDING'
plan['goalService']['immediateDeliverable']='N08-02 verify ordinary background replacement preparation and suspension boundary; then input, lifecycle and cadence review'
p.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
section='''
## 2026-10-23 读档/场景后台准备候选（定向验证完成，普通最终验收待完成）

不可变源目录/index改为Arc共享；`native_player_preparation.rs`提取独立程序准入，
`native_player_replacement_preparation.rs`共用读档/场景准备和安装逻辑。
既有有界存储线程现在名为`native-storage-prepare`，按序执行保存I/O或替换准备；
解码、源哈希/目录和独立呈现准入移到该线程，VM/world构建与最终安装仍在模拟所有者。
替换持有原有操作边界，后续Tick/旧世界输入不得越过；准确校验会话、执行修订、捕获Tick及源选择。
取消等待实际I/O退休，晚到候选不安装；保存回执、SDK邮箱、物理检查点和失败会话处理保留。

当前112个不同Rust用例（122次执行）通过，显式混合展示1项另行通过。
证据：`immutable-mesh-checks-i3s8npir/result.json`、`display-preparation-checks-zkxti0kl/result.json`（均在N08证据目录）。
原默认忽略的导出包场景用例仍忽略；不将定向检查当作完整资格。
初始普通Player读档/场景各300次呈现完成，最近一次后台准备约99/62ms，owner完成约101/64ms；
它们是单次冷操作墙钟，不是P95、端到端提速或稳定60Hz。
进一步发现读档等待期间错误执行旧世界Tick欠账判断，9次状态采样出现短暂过载/暂停；
原始观测及修复前失败用例`immutable-mesh-checks-y2hyov00`保留。
候选修复只在已拥有替换边界的等待中停止旧世界Tick调度判断，成功安装与失败返回仍沿用原处理。

初始候选`host-services-verification-r7hlss5c`的常态帧、三次原生姿态输入已采集，
Studio姿态输入因焦点变化中止，整个集合保持FAIL，未转为验收。
负责人已再次允许下一轮保持测试窗口焦点。最终候选`host-services-verification-7zivz9gs`待普通两端验证。
N08-02保持IMPLEMENTING，稳定60Hz仍NOT_QUALIFIED；完整矩阵、60分钟与光子测量未完成，人工听音OWNER_DEFERRED。
'''
for name in ['ENGINE-DEVELOPMENT.md','ENGINE-BASELINE.md']:
 p=root/'docs/development'/name;s=p.read_text(encoding='utf8');assert section.splitlines()[1] not in s;p.write_text(s+section,encoding='utf8')
print(json.dumps(dict(status=stage['status'],evidence=paths)))
