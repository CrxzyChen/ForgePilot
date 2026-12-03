"""Record implementation progress; ordinary windows remain a required gate."""
from pathlib import Path
import json,hashlib
root=Path(__file__).resolve().parents[2]
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
rust='artifacts/engine-product/N08/immutable-mesh-checks-ceitgn67/result.json'
mixed='artifacts/engine-product/N08/display-preparation-checks-25njh7o3/result.json'
for path in [rust,mixed]:
    report=read(root/path)
    assert report['status'].startswith('PASS_')
    for source,expected in report['sourceHashes'].items():assert sha(source)==expected,source
p=root/'docs/development/ENGINE-PLAN.json';plan=read(p)
service=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')['implementation']['serviceAutonomy']
stage=next(s for s in service['stages'] if s['id']=='display-projection')
stage.update(status='IMPLEMENTED_CANDIDATE_ORDINARY_VALIDATION_PENDING',contract='docs/development/contracts/N08-DISPLAY-PROJECTION-OWNER.json',
    targetedEvidence=[dict(path=x,sha256=sha(root/x)) for x in [rust,mixed]])
service['verification']['projection']='TARGETED_AND_EXPLICIT_MIXED_PASS_ORDINARY_PENDING'
p.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
p=root/'docs/development/ENGINE-DEVELOPMENT.md';text=p.read_text(encoding='utf8')
section='''
## 2026-10-23 展示转换后台所有者（候选，普通窗口验收待运行）

普通共享调度已选择独立展示准备：模拟捕获脏对象、删除、矩阵和动画绑定输入，
PresentationPreparer独占派生对象/灯光/相机/视觉LOD缓存；必要校验后才交付完整可合并状态。
无新线程或逐Tick回执；玩法相机、动画时钟和根运动留在模拟。冷启动/显式观察维持独立同步契约。
每个捕获批次校验精确提交身份及连续私有序号。输入/输出单条8MiB、可靠队列32MiB保持；
新增明确的派生缓存独立8MiB边界，不能称整体内存上限不变。失败隔离与关闭/替换退休保留。

当前`immutable-mesh-checks-ceitgn67/result.json`有64次定向执行通过（63个不同用例），
其中显式混合包用例默认忽略，已在`display-preparation-checks-25njh7o3/result.json`单独执行通过：
1198对象负载、32角色、12帧快照与调色板完全相等，捕获后继续修改/释放模拟对象不影响旧帧。
慢准备时普通调度能继续3Tick且窗口输入可接受；序号/身份/旧代拒绝、删除、相机驱动LOD、
不变网格复用、音频直达和窗口生命周期定向断言通过。较早43项及125次扩大检查保留为各自源码证据。

首帧真实超额失败保留在`display-preparation-checks-k548ppvb`及`display-preparation-checks-3n4i76fq`：
实际计费8,887,097字节。原展示捕获7,071,692字节同时保留即将替换的旧几何与新输入；
现提前释放种子中被替换的几何，保留灯光/相机成员参与原有顺序校验。捕获降到6,088,212字节，
130个变更对象、1027份保留种子Part；姿态预留1,278,564字节，原单条8MiB断言通过。
编译阶段计时数组长度不匹配、按住输入误写成只生效一次、收集器未处理Rust测试行前缀的原始失败均保留。

候选尚未通过普通Player/Studio输入、实际设备音频、事件循环与帧率复验；这些结果不能用单测替代。
阶段为IMPLEMENTED_CANDIDATE_ORDINARY_VALIDATION_PENDING。稳定60Hz仍NOT_QUALIFIED，加载准备尚未实施。
'''
assert '## 2026-10-23 展示转换后台所有者（候选，普通窗口验收待运行）' not in text
p.write_text(text+section,encoding='utf8')
print(json.dumps({'status':stage['status'],'evidence':[rust,mixed]}))
