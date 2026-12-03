# N12 基础能力中立样板

源生成器为 `scripts/engine-product/vertical/generate.mjs`，只组合既有正式模板、Game SDK 和版本化合同，不提供第二运行时。生成的工程可以在 Studio 打开、编辑和运行；所有者及验收范围见 `docs/development/contracts/N12-12-BASE-CAPABILITY-ACCEPTANCE.md`。

在已有仓库依赖/工具链的离线开发环境运行：

```text
node scripts/engine-product/vertical/generate.mjs <不存在的新目录>
```

`projects.json`列出三个工程的实际相对目录和Doctor准入结果。2D/3D样板分别消费复合体、固定/铰链/定距关节、SDK权限和真实存读；mixed样板组合2D形状、3D网格、项目多语言字体、Rendering图集/base档位、32声部audio/3总线控制及存读。另有原`navigation/fixture.mjs`覆盖2D/3D导航与避障。mixed不表示同一求解器同时运行两个物理维度。

普通运行前需要当前源码绑定的release Player；Windows使用原生MSVC构建，Linux/macOS使用本机Rust/QuickJS/native依赖构建，禁止把Windows二进制或旧来源当作其他目标证据。Linux图形桌面与正常Electron沙箱、macOS解锁桌面均是运行前提；不关闭沙箱或系统锁屏政策。

可复现的双Host检查如下，每次使用唯一attempt，避免覆盖成功或失败记录：

```text
node scripts/engine-product/physics/ordinary.mjs <binding.json> <simulation-attempt>
node scripts/engine-product/navigation/ordinary.mjs <binding.json> <simulation-attempt>
node scripts/engine-product/vertical/mixed.mjs <binding.json> <mixed-attempt>
node scripts/engine-product/vertical/export.mjs <binding.json> <export-attempt> <simulation-attempt> <mixed-attempt>
```

上述检查从源新建工程，使用普通Player及Studio NativePreviewService，经真实SDK操作、暂停/恢复、文件保存/读档和正常退出，核对呈现帧与资源/线程/进程清退。export使用同一个StudioGameBuildService，对这三种实际运行工程执行`build.native` release构建，再校验ZIP并启动可信解压入口。已有依赖、字体、原生二进制齐备时无需在线获取；没有模拟断网或宣称首次依赖安装可离线。

普通用户也可打开生成工程，在Studio“本机构建”中选择Development/Release并验证对应包。输出目录及本机目标取自构建回执，Windows保留.exe，Linux/macOS使用本机可执行权限；这是开发导出验收，不包含安装、签名、公证或发布。

保留原合同限制：Animation既有时钟/事件/根运动/恢复不重做；Scene/Behavior不扩大为任意热替换或多World。功能通过不代表实体IME/触摸/手柄、可听音频质量、热插拔、跨显示器DPI、驱动矩阵、最低硬件、稳定帧率或耐久资格。
