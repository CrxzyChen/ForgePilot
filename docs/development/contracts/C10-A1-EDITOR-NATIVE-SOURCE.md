# C10-A1 原生编辑画面同源准入

2026-11-06，生产改动前冻结。来源为研究站实际 `LIGHT_PROBE_LIGHTING_VERSION_MISMATCH`，以及 `artifacts/c10-light-probes-20261106/editor-native-projection-review-02.json`。运行回放通过不证明编辑视口通过。

## 责任与输入

普通 Studio 的 EngineView 统一消费完整、合法 Game SDK 项目的原生零 Tick 初始投影。编译器继续负责 manifest、组件、代码、资源闭包及源版本；原生 owner 复用 NativePlayer 初始准入和视觉投影，随后销毁临时运行会话，保留分离的编辑画面。打开临时会话会编译脚本工厂及初始化求解器，不能称为无 VM 或纯函数；不得执行游戏模块体、Tick、事件或对外音频/存储操作。

编译器增加显式内存场景覆盖：`{path, expectedSourceHash, content}`。仅替换选定 manifest 的 scene 文本，磁盘源必须仍匹配 expectedSourceHash；候选走完整已有验证，source index 记录候选内容哈希。其他文件、目录和依赖仍从项目受限读取。覆盖不进入普通持久定义缓存，不写项目或临时替换用户文件，不制造空 registry/modules。无覆盖的普通编译保持原合同。

编辑输入为 `scene-preview-source/1`，精确字段 `version, owner, native, scene`。owner 为本次 retained session 的不透明请求身份（非运行时句柄），在 transform/rebase 中不变；native 和 scene 来自正常编译结果。初始源及候选源上限64MiB，原生生成的 detached 画面上限16MiB。文件位于已隔离、退休后回收的 preview scratch。

## 协议和状态

新增显式入口 `--scene-source-preview-stdio`，控制协议 `scene-preview-control/5`；普通 Studio 仅使用此入口，不按字段缺失或错误回退 /4。旧 /4 仅保留既有明确 DTO 诊断入口及其原断言，不参与普通 EngineView 编排。

`snapshotHash/stateHash` 对收到的源 envelope 原始字节计算 SHA256，沿用请求序列、固定 source hash、候选 hash、frame sequence 的严格校验。候选路径仍为 owner scratch 内 state.json。原生从同一个 NativePlayer.snapshot payload 构造显式 detached editor DTO（`version:scene-editor-projection/1, owner, tick:0, payload`）；临时运行会话的随机身份不进入该 DTO。不得修改全局 runtime 身份校验或 offscreen fixed-fields 校验以容忍不匹配。资源/拓扑/材质变化仍需重新准入；探针源灯光/静态贡献者变化仍使旧烘焙失效。

ready/rebase 回复增加有界相机摘要，字段为原生选中的3D camera DTO或null；大小上限16KiB，UI验证数值、变换和投影字段后复用现有观察相机数学。图片、相机和选择几何须属于同一 accepted source/state，不能提前安装未确认候选。

普通 EngineView 删除 `prepareSceneRenderSource` 的初始与候选 TS 场景/挂点投影，以及 Workbench 对该 TS 投影成功的前置依赖。工程示意视图暂保留 TS 路径，明确不作为原生画面等价证据。未保存文本与已保存源必须区分 baseDiskHash 和候选哈希，不放松原磁盘匹配校验。完整文本候选接入必须使用已有编辑buffer/事务身份，不增加文件写旁路。

## 生命周期、失败与验证

仍只允许一个 retained request 在途；取消、超预算、版本错误、源变化及设备失败退休原 owner，不展示陈旧成功。相机操作不重新编译世界；transform/rebase 才按实际新源准备，性能分开记录。临时 NativePlayer 与派生资源按正常析构/owner退出回收。

检查合法源与普通零 Tick payload 一致，点光/方向光/材质/世界矩阵/稳定draw ID一致；带抛错模块体的项目不得在投影时执行模块。检查覆盖只影响选定场景、错hash/路径/损坏/取消拒绝、原文件不变。实际原生GPU验证研究站探针编辑画面、选择、观察相机、动态对象候选及取消、源接续/失效和关闭；普通Studio编辑画面独立于GameHost回放验收。旧不完整manifest测试保持原失败记录与断言，不补空业务字段来伪装兼容；新增合法完整项目覆盖新协议。

本合同不代表本轮已实施或验收，也不扩展动态天空、动态遮挡、稳定60Hz或设备资格。

## 普通宿主的计算守护路径（2026-11-06，修复前追加）

普通 Windows EngineView 的计算守护可执行文件由可信 Electron main 按既有 `applicationRoot/nativeBinaryRoot` 解析并显式传入内部会话；该内部字段不进入 renderer 的公开请求、项目 manifest 或游戏源。宿主必须在公开输入展开后覆盖可信路径，不能从测试或隔离目录中的 Player 路径猜测守护所在目录，也不继承整个环境。

Scene retained worker 路径要求显式、绝对的 `computeGuardExecutable`；缺失或相对路径在创建 scratch/派生进程前拒绝，worker 接收边界再次校验，不回退到基于 bundle 位置的旧推断。共享 `startWindowsComputeGuard` 对显式参数也校验绝对路径；其他既有服务暂保留未传参数时的原默认 resolver，本小步不宣称全体服务已迁移。普通 Scene 路径清退旧隐式 resolver 调用，继续保持 Windows job 的父子进程约束、READY 握手、预算及关闭时回收。

不存在或不可执行的绝对路径仍按实际启动失败返回，不能跳过守护启动、降级为无隔离运行或回退到另一工具。验证缺失/相对拒绝、实际 guard 启动失败后的 worker/scratch 退休，以及隔离 bundle 的普通 EngineView；保留原 16 个场景用例的身份、输入语义和断言。原普通窗口失败记录保留；后续 IPC 复现准确指出失效工具为 `studio-compute-guard.exe`，不把早先 UI 文本转录的 `studio-launcher.exe` 当作已核实调用链。
