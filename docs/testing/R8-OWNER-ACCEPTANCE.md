# R8 负责人验收材料

2026-09-20。负责人在本任务明确回复“验收通过”，结论 **ACCEPTED**。R8 工程条目 30/30（100%），P47–P52 完成。已知限制保留；此结论不代表发布批准。

## 可运行演示

| 演示 | 本地启动 | 已验证内容 |
| --- | --- | --- |
| 三表情头像 | [启动程序](<D:/game-creator/artifacts/p52-animation-package-LD9SLv/project/out/windows-development/Morph-Transaction-0.1.0-development-win-x64/Morph Transaction Development.exe>) / [完整 ZIP](<D:/game-creator/artifacts/p52-animation-package-LD9SLv/project/out/windows-development/Morph-Transaction-0.1.0-development-win-x64.zip>) | 原创 1,805 顶点、2,760 三角形头像，三个独立实例循环眨眼、微笑、张嘴。实际解压程序的 Tick 1/30/61/90 图片显示三实例变化，两个周期的中性态和峰值逐像素一致。 |
| 骨骼机器人 | [启动程序](<D:/game-creator/artifacts/p52-animation-package-m7YOIp/project/out/windows-development/R8-Animation-Workshop-0.1.0-development-win-x64/R8 Animation Workshop Development.exe>) / [完整 ZIP](<D:/game-creator/artifacts/p52-animation-package-m7YOIp/project/out/windows-development/R8-Animation-Workshop-0.1.0-development-win-x64.zip>) | 原创七骨骼机器人，下身运动、上身瞄准权重、脚本暂停/恢复及手部工具挂点。解压程序在 Tick 1/16/32/48/61 实际绘制，工具可见并跟随；原 P49 证据提供解析挂点和回放一致性。 |

程序需要同目录的 game 和其他依赖文件；使用完整目录或解压完整 ZIP。它们是独立测试程序，没有替换当前 Studio。

![三表情峰值](D:/game-creator/artifacts/p52-expression-package-motion-ac4af94b/tick-30.png)

![机器人与工具](D:/game-creator/artifacts/p52-package-motion-ef1a42a0/tick-16.png)

## 建议查看步骤

1. 打开三表情程序，查看三个头像是否连续循环、变形是否符合工程演示目的；这是参数化测试资产，艺术质量由负责人判断。
2. 打开机器人程序，查看腿部运动与手臂/工具跟随，确认机器人完整可见。
3. 如需亲自检查编辑流程，用 Studio 打开演示工程：[表情工程](<D:/game-creator/artifacts/p52-animation-package-LD9SLv/project/project.aigame.json>) 或 [机器人工程](<D:/game-creator/artifacts/p52-animation-package-m7YOIp/project/project.aigame.json>)。动画文档、模型源、图和挂点配置均保留；已有测试验证预览取消、原生审批、编辑、撤销/重做、关闭重开与实际画面。
4. 验收结论已记录：2026-09-20，负责人回复“验收通过”。以上步骤保留，便于后续复查。

## 范围与证据

| 范围 | 机器证据和边界 |
| --- | --- |
| P47 协议、采样、预算、语义 ID、事务 | [P47 审查](P47-ACCEPTANCE-REVIEW.md)；版本冻结、解析期望、非法输入、重开、真实 MCP/Workbench。 |
| P48 导入、GPU 蒙皮、实例控制、跨端画面 | [P48 审查](P48-ACCEPTANCE-AUDIT.md)；GLB 与来源映射、连续双骨骼变形、材质/裁剪、取消/重导入。 |
| P49 混合、状态机、脚本、事件与挂点 | [P49 审查](P49-ACCEPTANCE-AUDIT.md)；机器人实际组合演示、独立检查点和篡改回放拒绝。 |
| P50 时间轴与编辑历史 | [P50 审查](P50-ACCEPTANCE-AUDIT.md)；生产 Workbench 与原生编辑后结果、预览/取消/多步历史。 |
| P51 骨架/权重、IK、重定向、表情 | [P51 审查](P51-ACCEPTANCE-AUDIT.md)；不同体型、约束、根运动/碰撞/挂点组合、完整表情头像及节点动画。 |
| P52 性能与交付 | [P52 审查](P52-ACCEPTANCE-AUDIT.md)；压缩/LOD、隐藏释放/取消、干净依赖重建、迁移、CPU/GPU/内存与真实窗口。 |
| 本次独立交付 | artifacts/p52-05-handoff/result.json 核对来源、MCP 审批审计、Workbench 结果、两份 ZIP 与受信任程序哈希。头像 LD9SLv、循环 ac4af94b；机器人 m7YOIp、运动 ef1a42a0。 |

历史审查文档保留各阶段当时的未完成记录；当前状态以路线图和本文件日期为准。机器基线和负责人签收分别记录。

## 保留的限制

- 固定本机原生窗口使用 Intel Iris Xe；1/32/256 技术实例 P95 为 5.3/14.5/113.8 ms。256 实例未达到 60 FPS，也不代表复杂角色规模预算。GPU 蒙皮微基准单独使用 RTX 3060。
- 独立包支持项目的动画 IR 运行依赖；发布模型 GLB 仍是静态网格，不等于可向任意外部软件导出完整骨骼/图/事件动画。
- 状态机使用表单编辑；根轨迹观察显示源片段单周期平移。参考各阶段文档中的插值、迁移、采样器及格式支持边界。
- 两个演示使用同一优化版 Player，ZIP 是未发布、未安装的 development 测试产物；未签名、未进行发行验收。机器人是刚性机械加权资产，连续有机蒙皮有独立解析资产证据。
- 负责人已接受本次工程交付及所列限制；不额外宣称任意导入角色、任意动画格式或所有硬件均已适配，也不将演示资产视为任意商业艺术标准的认证。

## 本轮失败及修正

机器人首次独立截图头部裁切；重新取景后 m7YOIp 全身可见，旧 AZZ4F2 记录保留。首次 lint 误调用 ESLint，随后按项目 oxlint 执行；新增脚本的显式 any 已改为具体类型，定向 lint 和 TypeScript 检查通过。没有因此重跑无关阶段测试。
