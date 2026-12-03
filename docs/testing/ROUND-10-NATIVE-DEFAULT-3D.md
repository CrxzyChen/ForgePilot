# 原生默认 3D 项目入口

2026-09-28，状态 IN_PROGRESS。冻结预期见
[R10-NATIVE-DEFAULT-3D-v1.json](R10-NATIVE-DEFAULT-3D-v1.json)。
此项补齐 R10 的默认入口，未完成 P59/P60/P61/P62 的复合验收；总进度仍为 1/15。

## 实现

新建 `empty-3d` 不再默认使用旧脚本运行时，而是生成 `native-project/7`，
选择 metadata、Prefab 来源、Transform3D、空间 bounds、Camera3D、cube Mesh3D
及 opaque material。新建 `empty-2d` 保持 `/3`。两者共同使用
`templates/native-sdk` 的 SDK 声明、数值输入、原生 gameplay/test 技能及
AGENTS 合同；维度层只维护默认清单与维度说明，避免复制两套会漂移的 SDK。

项目 lineage、MCP `script.api` 和证据脚本已跟随共享位置。缺失原生清单
仍按原生项目报错，不降级；原有 `core:native-2d` lineage 继续识别。
保留明确选择 `legacy-v1` 的入口，不修改既有项目。普通 mixed `empty`
仍用既有后端；显式原生 mixed 在写项目文件前拒绝，不能把空项目可创建
当成混合呈现已经实现。

3D 技能先检查所选后端及 runtimeSupport，不再要求原生基础项目添加
尚未支持的 Light。已有建模技能、引用文档和项目美术规则保留。此次没有
修改 Rust 数值、物理或绘制实现，也没有发布或替换用户活动客户端。

## 当前证据

| 检查 | 结果及记录 |
| --- | --- |
| 默认 3D 普通开发链路 | `artifacts/r10-native-template-3d-v1/run-SxYCCv/result.json`：PASS。Doctor、语义创建对象/组件、自定义组件、脚本类型检查、数值输入与单步 x=1/updates=1、重开、启动场景事务、开发包 Player、显式 legacy 与缺失清单拒绝。 |
| 原有默认 2D | `artifacts/r10-native-template-v1/run-Pf82P0/result.json`：同类链路 PASS，保持 `/3`。 |
| 源模板及搬迁安装位置 | `artifacts/p38-project-knowledge-lBHEf6/evidence.json`：六种初始化组合 PASS；共享 SDK/技能逐字一致、引用完整、无残留占位符，mixed 原生请求在写入前拒绝。 |
| SDK/MCP 发现 | `artifacts/r10-native-sdk-description-v2/run-XqfJD1/result.json`：声明、MCP 一致性与隔离安装入口 PASS。 |
| 默认 3D 真实 Player 窗口 | `artifacts/r10-native-default-render3d-v1/run-2ptQRL/result.json`：从默认 3D 创建，不覆写初始版本/builtin 选择。三进程状态/呈现一致；增量转换 `[0,0,2,1,0]`；独立 Node-free Player 实际 wgpu 窗口呈现三个 cube 并捕获图像。 |
| Electron WebGL 对照 | `artifacts/r10-native-render3d-webgl-v1/run-g5mosw/result.json`：PASS。复用同一快照，前景几何 IoU 0.998388，超过既定 0.98 阈值；预热上传 0。 |

已实际查看两张 1920×1080 捕获图：左侧为层级变换后的蓝/橙 cube，右侧为
独立绿色 cube，投影、可见范围与遮挡一致。此检查验证基础几何画面，
不代表完整 PBR、光影、资源或艺术质量验收。

两份共享技能和 3D 场景技能结构校验通过，变更实现及三个检查入口的定向
lint/typecheck 通过。源码/二进制/夹具在相关运行前后校验，图像与报告另存
哈希复核记录。
汇总见 `artifacts/r10-native-template-3d-v1/run-SxYCCv/verified-summary.json`：
1,007 条哈希复核通过，包含项目文件；另记录 6 份报告、3 份技能校验及
两张已查看图像的身份。独立 Player 二进制与本次开发包源二进制一致。

## 尚未完成

mixed 原生场景、默认项目完整资源/动画/音频/UI、真实 AI 制作与修复旅程、
性能和生命周期资格仍待完成。语义输入单步不是 OS 键盘输入延迟证据，
窗口 smoke 的少量帧耗时也不是固定档案性能测量。原有冻结文件及历史报告
中的“3D 仍需显式升级”描述只适用于其当时模板，不覆盖本次新建 3D 入口。
