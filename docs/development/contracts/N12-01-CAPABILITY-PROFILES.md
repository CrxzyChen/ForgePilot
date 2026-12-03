# N12-01：能力档案、版本合同与支持状态

状态：DONE，限当前源码绑定的功能验收。2026-11-12用户明确授权本项实施，覆盖前一轮仅文档限制；N12-02及后续项目不在本次实施范围。性能N08-09、N09/C11与设备资格独立。

## 冻结

修改前源码/Host/检查器、完整原计划及源码归档：`artifacts/engine-product/N12/capabilities-before-01/`。新跑原完整Rust：`artifacts/r10-architecture/rust-regression/run-GzcE7U/result.json`，1888项=1668通过、0失败、220原ignored；261原库覆盖保留。此前失败证据不删除。旧Player/Studio原51项分析器、Rendering原35/现51编译控制、17检查入口/85变异及ADR0029规则保留。

## 冻结合同与边界

- Core只定义中立能力声明、版本化项目需求、支持状态与协商回执DTO；不读设备/文件、不协商玩法。
- 每个Server自行声明实际已接入的有限合同及依赖；Runtime汇总其实际模拟后端，Application组合当前服务。登记声明不等于该场景启用，也不自动建立SDK、普通入口、性能或设备通过证据。
- Platform API定义中立平台快照；实际Drivers报告已实现端口、编译目标/后端以及已打开设备的事实。已编译驱动不等于硬件可用，文件端口存在不等于某路径有写权限。未探测设备明确保留NOT_PROBED。
- 编译器验证并携带`engine-capability-requirements/1`需求；Application使用可信宿主注入的不可变安装档案执行最终准入。项目不能提交自称支持的档案。无需求的旧项目维持原行为和错误合同。
- 每条需求指定ID、精确合同版本、失败策略`reject`或显式`disable`。未知、不可用或版本冲突的必需项拒绝；允许disable时回执列明实际启用/禁用及原因。disable不删除内容、不降低预算/画质，也不绕过原领域准入；不支持的实际内容仍由原验证拒绝。
- 不传入平台档案的Application入口仅能承诺无设备的服务；不可凭当前OS猜测驱动可用性。场景切换/候选恢复沿用同一可信档案，不从存档恢复能力事实。
- 档案分开记录实现、SDK/准入、普通路径验证、性能、设备状态；运行时不从枚举或启动成功生成PASS。源码摘要/构建目标/配置来自构建过程，项目修订及实际后端事实进入回执；验收再绑定实际可执行文件SHA256。
- 协商/序列化位于冷启动与候选准入；档案通过Arc共享，不进入Tick、输入事件或绘制热循环。所有集合/文本有界，不引入第二运行库或全局可变服务定位器。

## 实施与验收

1. Core合同/Schema → Platform事实与各Server声明 → Application协商与来源绑定 → 编译器/普通Host消费 → 恢复/切换传播与门禁。
2. 中立普通模板分别证明满足、未知必需项、显式禁用、精确版本冲突；另测格式错误、重复/超限、伪造支持、平台未探测及候选状态隔离。
3. 保留全部原断言/ignored；新跑相关Rust/TS、ADR0029/分层和Rendering普通API控制，再跑普通Player/Studio原51项及新增能力场景。逐项记录失败/退休，验收后更新唯一计划和镜像。

本项不实现IME、复杂文字、关节、联网、新平台或渲染效果；这些在档案中不能被提升为支持。原版本/领域验证继续负责具体内容约束，能力合同只增加共同的可查询准入层。

## 实际入口和支持语义

普通 Player 的 `--engine-capabilities` 单独参数返回 `engine-capability-profile/1` JSON，不创建窗口或探测设备。Host 在打开 Application 前注入同一实现产生的安装档案；Rendering 打开图形设备后另报带实际后端及代际的档案。后者是本次设备观察，不把所有端口标记为硬件已可用，也不改变原准入回执。

项目在 `scripts/runtime.json` 原 manifest 中可增加以下字段；manifest/SDK 原版本保持不变：

```json
{
  "capabilities": {
    "version": "engine-capability-requirements/1",
    "features": [
      { "id": "server:text-basic", "contract": 1, "fallback": "reject" },
      { "id": "platform:ime", "contract": 1, "fallback": "disable" }
    ]
  }
}
```

这是附加字段示例，不是完整 manifest。编译器只验证需求结构和版本并携带到 `runtime.native.capabilities`；Application 验证实际提供者、依赖与精确版本。单项最多96个ASCII字符，最多32项，ID不得重复，合同版本1–65535，不接受未知字段或项目自报支持档案。回执含来源修订、安装档案SHA256、请求/所选版本及禁用原因。旧项目缺省不增加需求或更改原来源修订。

| 已登记合同（均为版本1） | 提供者／已接入范围 | 未由本合同建立 |
| --- | --- | --- |
| `server:physics-basic` | Physics：现有2D/3D刚体、形状、查询、角色 | 复合碰撞体、关节 |
| `server:navigation-3d` | Navigation：3D区域/portal、路径、障碍重规划 | 2D导航、本地避障 |
| `server:animation` | Animation：已有确定性求值与选定控制器合同 | 所有动画格式和第三方导入 |
| `server:text-basic` | Text：内置字体、现有段落流与CPU字形缓存 | 复杂shaping、项目字体/回退、GPU图集 |
| `server:cpu-resources` | Resources：CPU租约、内容版本与预算 | 任意沙箱/归档提供者 |
| `server:storage` | Storage：版本化容器和有序作业，实际I/O由Context注入 | 路径可写、断电或云存储保证 |
| `server:audio-mixing` | Audio：现有PCM解码、混音、音量总线 | 设备已打开/可听见、DSP图 |
| `server:rendering-basic` | Rendering：已有选定渲染合同；依赖graphics-port@1 | 所有效果、GPU特征档位和可用物理适配器 |
| `platform:files-native` | Drivers：原生File/Path端口 | 具体路径权限、沙箱提供者 |
| `platform:window-input` | Drivers：winit窗口/键鼠事件 | IME、手柄、触摸、多窗口完整合同 |
| `platform:graphics-port` | Drivers：当前构建wgpu端口 | 设备/表面打开成功、性能 |
| `platform:audio-output-port` | Drivers：原生输出流端口 | 具体端点、录音、人工听音 |

`available` 表示当前组合中该有限实现合同及其声明依赖存在，不表示场景已启用或硬件已通过；`scope` 明确限制。`implementation=LIMITED`、`admission=SUPPORTED_CONTRACT` 与 `sdk=EXPOSED/ENGINE_CONSUMED` 分别描述实现、需求准入和现有SDK接入方式，不新增guest API。运行时的 `ordinaryValidation=NOT_RUN`、`performance/deviceValidation=NOT_QUALIFIED` 不由启动自改为PASS；外部验收报告绑定源码/二进制/实际后端后独立记录功能结果。

构建来源摘要覆盖 `build.rs` 列出的 crates、schemas、compiler/contracts、SDK、选定第三方后端与Cargo配置内容，按路径和字节长度编码计算SHA256；不是Git HEAD，也不是全仓库或安装包签名。验收另复算源码摘要并绑定可执行文件SHA256。冷路径构建/准入共享不可变Arc，普通Tick、渲染循环和输入热路径无协商、序列化或扫描。

本项清理的是“来源、需求与支持事实混为一谈”的入口职责，没有替换求解器或另建能力运行时。原项目模板 `project.aigame.json.capabilities` 标签、已安装SDK合同、领域内容Schema和预算检查各有独立用途，保留且不被当作运行能力证据；无需求的旧 `open/admit_source` 是同一准入实现的缺省入口，不是旧实现副本。

## 本次验收结果

总报告：`artifacts/engine-product/N12/capabilities-acceptance-01/acceptance.json`，A1/A2/A3均为PASS；计划修订76仅将N12-01置DONE，下一规划项为N12-02。其余79个任务对象、原验收条件、N08/N09/C11与设备暂缓不变。

| 验证 | 实际结果／证据 |
| --- | --- |
| 新完整Rust | `artifacts/r10-architecture/rust-regression/run-q9AmDC/result.json`：1894项，1674通过、0失败、220原ignored；与修改前1888项逐执行身份/状态比对，仅新增6项能力测试 |
| 原断言与来源 | `N12/capabilities-audit-03/result.json`：2815个原Rust测试声明、16614条断言及ignored标记保留；冻结范围62个原TS测试文件逐字节不变；独立复算2506个构建来源文件摘要一致 |
| 新TS与原预算 | `N12/capabilities-ts-03.log`：10/10；缓存修订、严格需求、原资源预算/安全上限均保留 |
| ADR0029与分层 | `N12/capabilities-acceptance-01/gates.json`：八组原28项、29个包/187个负例通过；新登记仅为中立DTO/领域声明依赖与构建期SHA256，不放宽禁止World/设备越界规则 |
| Rendering普通API | `N11/api-privacy-n12-capabilities-01/result.json`：51/51普通release编译控制，features为空；17检查入口/85变异仍由分层门禁校验。仅新增声明/中立事实快照两个公开入口 |
| 普通模板能力场景 | `N12/capabilities-ordinary-04/result.json`：模板组合器、普通Player准备/进程和Studio NativePreviewService，四种请求各跑两端，共8/8；严格来源/二进制/档案摘要/实际后端绑定，high保持不变，进程退休 |
| 原完整普通路径 | `N12/capabilities-original-ordinary-01.json`：同一release、原Frontier负载，Player与Studio各79.5秒、原51/51；暂停/恢复/保存/读档及受跟踪资源退休条件保持不变 |

表中缩写 `N12/`、`N11/` 均位于 `artifacts/engine-product/`。同一普通构建为 `N11/build-ordinary-n12-capabilities-01/binding.json`；源码摘要 `1e4bfcc1d66e47b08922940122364f09bd6ec80437db80f5ff00c955e0769e5d`。二进制SHA256与实际后端记录在总报告及各普通运行回执，不以Git HEAD或仅编译成功代替实际执行。

新增普通场景使用永不登记为产品能力的 `test:n12-missing-capability` 验证拒绝/显式禁用，避免把“IME永远缺失”或“永远只能12项”写成长期断言。IME本轮仍未实现。启动准入失败发生在READY之前，具体 `ENGINE_CAPABILITY_*` 原因走现有进程诊断；Host仍保留原 `NATIVE_GAME_HOST_EXIT_UNPROVEN` 等失败语义，不伪造READY/CLOSED。第一次新增脚本误从传输异常取领域原因，已只修正新脚本的取证通道，其失败、源码和日志完整保留。

全仓 `npm run typecheck` **仍有4处失败**，不标PASS：`lib/engine-product.ts` 中既有N11-04 implementation字符串与期望对象类型不符、分层检查器的CargoDependency.req类型、composite-effect示例SDK模块解析、native-weather原测试的boolean类型。四处相关源码及N11-04任务与冻结基线一致；这是依据源码同一性分类，不冒称跑过修改前全仓TS通过。本次新增fallback类型推断问题已修复，余四处记录在 `N12/capabilities-typecheck-baseline-01.json`，原失败与断言未删除。

中间依赖登记失败、未完成新Rust时读取旧回执导致的组合门禁失败及上述新脚本失败均保留，未改原检查来获得PASS。没有新运行库、任务线程、World/设备所有者或普通热路径协商；本项没有旧能力实现可迁移/删除，原SDK与领域验证按独立职责继续使用。

本次只证明功能与职责边界。普通Studio证据覆盖NativePreviewService，不等于Workbench人工操作；真实窗口/后端观察不等于物理输入、听音、新平台、设备矩阵或长时资格。稳定60Hz/240FPS、长期内存、最低设备与其他设备暂缓仍独立，不从本项结果提升。

后续来源更新：N12-02已将原生File返回改为后端私有Reader/Lease，补齐System位置、只读包与受限流，并复用原合同编号与容器/SDK版本。上表是N12-01当时范围；当前实现与独立证据见[N12-02合同](N12-02-SYSTEM-PROVIDERS.md)。
