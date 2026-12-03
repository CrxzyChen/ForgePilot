"""Record verified ownership, retaining unsuccessful performance qualification."""
import json,hashlib
from pathlib import Path
root=Path(__file__).resolve().parents[2]
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
evidence='artifacts/engine-product/N08/host-services-verification-pb1znn0f/display-projection-owner-acceptance.json'
report=read(root/evidence);assert report['status']=='PASS_ORDINARY_DISPLAY_OWNER_NOT_FULL_QUALIFICATION'
guard='artifacts/r10-architecture/P68-01/run-GctxDq/result.json';g=read(root/guard)
assert g['status']=='PASS' and len(g['cases'])==4 and all(c['status']=='PASS' for c in g['cases']) and not g['failures'] and not g['skips']
p=root/'docs/development/ENGINE-PLAN.json';plan=read(p)
service=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')['implementation']['serviceAutonomy']
stage=next(s for s in service['stages'] if s['id']=='display-projection');stage.update(status='VERIFIED_ORDINARY',evidence=evidence)
service['displayAcceptance']={'path':evidence,'sha256':sha(root/evidence),'status':report['status']}
service['verification'].update(projection='PASS_ORDINARY_OWNED_DISPLAY_PREPARATION',ordinaryPlayerStudio='AUDIO_AND_DISPLAY_STAGES_VERIFIED_ORDINARY',inputAndLifecycle='AUDIO_DISPLAY_1440_INPUT_AND_32_LIFECYCLE_CASES_PASS')
next(s for s in service['stages'] if s['id']=='load-preparation')['contract']='docs/development/contracts/N08-BACKGROUND-REPLACEMENT-PREPARATION.json'
plan['goalService']['immediateDeliverable']='N08-02 background replacement preparation: reads/decoding/source admission on storage owner; world install on simulation; ordinary validation'
p.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
section='''
## 2026-10-23 展示转换后台所有者（普通入口已验证，加载准备待实施）

证据：`artifacts/engine-product/N08/host-services-verification-pb1znn0f/display-projection-owner-acceptance.json`。
共享Studio/Player每端4201个展示批次、658238个脏对象捕获、1次冷种子交接；后台准备无待办。
最终控制报告按原契约保留1个空取消回执（计费32字节），不是展示帧；输入与操作在途为0，线程已实际退休。
原8MiB输出/32MiB可靠队列未提高，派生缓存有独立8MiB限额；不宣称总内存额度不变。

固定同负载ABBA诊断（每轮240次呈现，Tick61–240采样）中，模拟所有者每Tick执行P95
从6.5746/6.1802ms降至4.5104/4.5102ms；热路径展示转换工作量为0，同量27186对象改为捕获。
捕获P95为0.7489/0.8029ms，后台展示转换与缓存更新/组装P95为2.6890/3.2203ms。
该工作已经迁移而非消失；后台总准备耗时增加。上述是分段执行墙钟，不是总CPU或端到端收益。

两端各4200组CPU/GPU/呈现记录完整关联。既有窗口+渲染所有者CPU指标P95为11.3547/10.9247ms，
GPU主通道P95为3.746816/3.693568ms；该CPU指标不包含模拟或PresentationPreparer，不可当作全引擎CPU。
新状态呈现59.868010/59.881787每秒，重复Tick8/7次；呈现间隔P95为18.540/18.199ms，最大21.524/22.933ms。
本轮1440个输入通过既有100ms软件预算：原生姿态60.0614/67.0729/66.2564ms，
Studio姿态61.2944/66.3337/59.9509ms；材质48.1531–55.3252ms。
相比上一音频阶段，整体输入和新状态呈现没有改善；仅认定模拟必等链路缩短，稳定60Hz仍NOT_QUALIFIED。

当前63个不同Rust用例（64次执行）通过，加上显式混合包1项（32角色、12帧快照/调色板等价）。
默认忽略的显式混合包用例已实际单独运行；不将其他历史GPU资格忽略自动关闭。
32项普通生命周期、12项设备音频/回录、三图与设备重建、12项展示损坏控制、10项音频损坏控制、4项依赖检查通过。
窗口mixed/UI回调P95为0.064/0.061ms，派发P95为0.165/0.354ms；20次UI动作通过，最大UI回调9.966ms。
人工听音仍OWNER_DEFERRED。原超额、测试期望和收集方法失败保留；未重采/覆盖失败以伪装通过。

音频与展示职责阶段VERIFIED_ORDINARY，N08-02继续IMPLEMENTING；完整矩阵、60分钟和输入到光子NOT_RUN。
下一项按`N08-BACKGROUND-REPLACEMENT-PREPARATION.json`迁移读取、解码和独立源准入，保留模拟世界创建/安装。
展示准备中的完整状态组装与字节计费仍需进一步优化，不能以本次所有权迁移代替性能资格。
'''
for name in ['ENGINE-DEVELOPMENT.md','ENGINE-BASELINE.md']:
    p=root/'docs/development'/name;text=p.read_text(encoding='utf8')
    assert '## 2026-10-23 展示转换后台所有者（普通入口已验证，加载准备待实施）' not in text
    p.write_text(text+section,encoding='utf8')
p=root/'docs/architecture/0032-asynchronous-game-host-services.md'
with p.open('a',encoding='utf8') as f:f.write('''
## 2026-10-23 展示转换与视觉LOD所有者（普通入口已验证）

普通共享调度在模拟所有者捕获自有脏对象、删除、变换矩阵及动画绑定输入；精确提交身份加连续私有序号交给PresentationPreparer。
该线程独占派生对象、灯光、相机绘制参数和视觉LOD缓存，完成原有准入/顺序校验后才发布可合并的完整画面。
玩法中的相机决定、动画时钟、根运动仍为权威模拟；不新增逐Tick回执或线程。
每世界冷种子只交接一次，丢弃即将由已捕获输入替换的旧几何，保留原有灯光/相机校验顺序。
派生缓存独立上限8MiB；捕获/输出预留沿用8MiB，可靠队列32MiB。输出实际计费后缩小预留。
显式完整观察在冷生命周期边界重建局部投影，再回到普通调度时退休该临时副本；禁止把陈旧局部缓存当当前快照。
确定性同步入口共用同一转换实现，不作为异步失败后的回退。失败隔离、代次替换和实际线程退休保留。
普通验收见`host-services-verification-pb1znn0f/display-projection-owner-acceptance.json`；模拟必等耗时缩短，整体输入/新状态呈现尚未改善，稳定60Hz未取得资格。
''')
p=root/'docs/ENGINE-FRAMEWORK-WORKFLOW.md'
with p.open('a',encoding='utf8') as f:f.write('''

### 2026-10-23 普通服务直接交付

普通音频由`native_audio_direct.rs`直接交给现有音频所有者，窗口不推进其逐Tick时钟。
普通展示由`native_player.rs::step_prepared`捕获独立脏输入，`native_display_preparation.rs`在已有PresentationPreparer中拥有派生缓存；
`native_display_conversion.rs`共用冷/同步与后台的原转换算法。画面完整校验后才进入RenderOwner最新状态通道。
姿态采样、显示转换、窗口/渲染执行与GPU各自测量，不能把任何一个分段当作全引擎CPU或输入到光子。
当前普通验收和未完成加载阶段以机器计划为准；目标后台读取/解码/源准入不得迁出实际VM/world安装责任。
''')
print(json.dumps({'status':stage['status'],'evidence':evidence,'architectureGuard':guard}))
