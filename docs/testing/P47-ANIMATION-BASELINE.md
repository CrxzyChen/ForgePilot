# P47 动画协议与采样首轮证据

2026-09-15，Windows，Node v24.11.1。P47 进行中，复合验收项尚未勾选。

- 实现：版本化 JSON Schema、字段诊断解析器、固定 tick 局部 TRS 采样。
- `node scripts/check-p47-animation.ts`：PASS；15 类非法变体、预期平移/旋转/
  STEP/三次插值、循环与末尾边界、非法时钟、奇异旋转和 181 个重开采样点。
- `npm run typecheck`：PASS。
- `npx oxlint studio/animation scripts/check-p47-animation.ts`：修正测试诊断字符串
  的 lint 问题后 PASS；相关文件已格式化。
- 最终测试报告：`artifacts/p47-animation-3HwbHC/report.json`。
- 测试源 SHA-256：`176510deb9f8073392cc0ca39a7793201a674ee3bd0557041cb47c7df55ed56f`。
- 来源：`tests/fixtures/animation/README.md`；数学测试数据，无外部素材依赖。

追加：绑定矩阵与 CPU 蒙皮参考计算已实现。`node scripts/check-p47-skinning.ts`
通过：偏移网格/关节绑定不变形、90 度旋转与混合权重的解析预期位置、
非均匀负缩放求逆、动画零缩放、逆序层级、4096 节点链、缺失顶点拒绝、
四类错误矩阵和保存重开一致性。证据：`artifacts/p47-skinning-p30QXz/report.json`；
偏移绑定源 SHA-256：`b6e644d54218709b5eadcb3a0c0ff9d4f28bde539f2a790415e9a903f19bff0d`。
扩展后的类型检查通过，原解析/采样回归通过。

当前是解析、局部/世界姿态和 CPU 顶点证据；不是可见蒙皮验收。协议仍为草案，
完整网格依赖和实例状态还需补齐。写入 MCP、事务回滚、GPU、真实 Studio 动画、
原生 Player、负责人验收均 NOT_RUN。没有打包、部署或重启活跃客户端。

## 共享命令与真实 MCP 追加证据

`node scripts/check-p47-animation-mcp.ts` PASS：在新建隔离工程中，通过真实 stdio
Engine MCP 调用 describe/query/validate/sample，与 StudioCommandRegistry 输出
逐项一致。源文件和撤销历史保持不变；过期哈希、未知参数、越界路径被拒绝；
非法源通过结构化诊断返回。来源数学资产的哈希仍为上述原始测试源哈希。

证据：`artifacts/p47-animation-mcp-tbbeEa/report.json`。相关 lint 与 typecheck
均通过。这是只读 MCP 基线，不代表动画变更预览、原生审批应用或事务回滚验收。

后续增量：`animation.preview` 已通过真实 MCP 与共享命令一致性检查；返回
标准 project.file.create/write 操作，交由现有 ChangeSet 流程执行。隔离测试验证
修改预览/提案不落盘、未授权 apply 被拒绝、生产原生工具授权入口应用、精确
逆向提案回滚原字节、审计记录及通用写入拒绝非法权重。
证据：`artifacts/p47-animation-mcp-6e3WDM/report.json`。
测试直接调用原生工具授权边界，不代表真实模型触发原生审批 UI 已验收。
首次测试使用错误的异常文本匹配失败，改为检查结构化错误 code 后通过。
创建路径的完整回滚场景、网格依赖闭包与实例协议仍待验证，P47-05 不勾选。

## 创建、冲突保护与实例状态增量

创建场景已补验：真实 MCP 创建预览与提案不落盘；授权应用后，新 registry 重开
得到预期姿态；回滚遇到后续文件修改时拒绝覆盖，恢复基线后删除新建源，保留
无关动画文件。重命名/复制到动画源路径现在也执行协议校验，非法数据无法借此进入。
证据：`artifacts/p47-animation-mcp-7fYWLI/report.json`。

新增版本化实例状态与纯 CPU 控制：实例 ID、动画/片段引用、固定时钟锚点、
位置、分数速度、播放与循环状态。暂停/恢复、半速、定位、实例独立和 255 个
序列化重开采样点通过。证据：`artifacts/p47-instance-HUhZkc/report.json`，
入口 `node scripts/check-p47-animation-instance.ts`。原采样回归亦通过。
首次类型检查发现联合类型分支收窄问题，显式限定 speed 分支后 lint/typecheck 通过。
此实例协议仍未接入场景组件、MCP 控制或 Player；完整网格依赖闭包仍待完成。

## 完整控制网格测试资产

新增 deformation-strip 的模型源和动画源：六个稳定顶点、两个四边面，通过现有
模型构建器生成四个三角形。新增 meshPartId，避免同一资源的多个部件顶点混淆。
`node scripts/check-p47-animation-mesh.ts` 验证绑定不变形、弯折解析预期位置、
错误资源/部件、失效顶点与未加权顶点拒绝。最初证据：`artifacts/p47-mesh-AgKuik`。
源码与哈希见各报告；项目资源清单解析和完整依赖事务尚未接入。

协议草案增加字段后，解析/采样、CPU 蒙皮、实例状态和真实 MCP 事务回归全部通过：
`artifacts/p47-animation-5ccfhL`、`artifacts/p47-skinning-wwYVwz`、
`artifacts/p47-instance-6M2FSx`、`artifacts/p47-animation-mcp-JSTvlk`。
当前基础 fixture 哈希为 `4ecad747a6d4612c46fe513b9064898fb0eb466e34cd7cbaa0cd3f0eee00d3ba`；
前文哈希保留为历史修订证据。相关 lint 通过。

## 项目模型源依赖查询

`animation.dependencies` 已接入共享命令与真实 Engine MCP，从资产清单中的
model-recipe mesh 条目读取 source.path/sourceHash/modelId，再检查指定部件
与全部蒙皮顶点。返回清单和模型源的修订 guards，不把发布 GLB 当作编辑源。
隔离测试验证六顶点解析、共享结果一致、修改模型源后失效与重复资源身份拒绝。
证据：`artifacts/p47-animation-mcp-bzX4dH/report.json`；相关 lint/typecheck 通过。

测试清单仅构造本解析器需要的模型源注册字段，不包含真实发布 GLB；不据此认定
资源发布有效。依赖查询尚未成为写入预览/应用的必经检查，材质贴图闭包、二进制
完整性和 GPU/Player 仍待实现。P47 完整验收计数保持不变。

## 模型源依赖写入门禁

依赖解析现在是含蒙皮动画的 preview、通用文件写入和已审批文件应用的必经
校验；批准的多文件候选可覆盖依赖读取，避免只检查旧磁盘状态。测试改用完整
变形条带与模型源注册记录。新增验证：修改模型源后，预览和直接写入拒绝，
已授权提案因基线变化拒绝，动画原字节保持；恢复基线后应用和回滚仍通过。
证据：`artifacts/p47-animation-mcp-uiRiuX/report.json`。
当前事务 fixture 哈希：`1792eefd8c558f0ea426cec6712d55dbe2bcfa2586f2b404043c66f400687646`。
候选字节哈希的类型错误已修正，相关 lint 与 typecheck 通过。

仍未验收：模型/动画/资源清单同时变化的完整发布事务、发布 GLB 完整性与材质
贴图闭包。该测试验证原生工具授权服务边界，未模拟用户原生审批界面的交互。

## 多文件拓扑依赖事务

已验证模型源、资产清单与两个动画源的四文件事务：重命名一个控制顶点，更新
模型边/面引用、两个蒙皮的顶点引用及清单源哈希。提案不改磁盘，授权应用后
六顶点依赖解析仍通过，精确逆向事务恢复全部四文件原字节。
另构造最后一个动画引用失效的候选，提案拒绝且四文件均保持原样。
证据：`artifacts/p47-animation-mcp-nOws5I/report.json`；测试入口仍为
`node scripts/check-p47-animation-mcp.ts`，相关 lint 通过，类型检查通过。

该证据补齐可编辑源之间的事务验证，不包括发布 GLB/材质贴图，也不证明真实
GPU 动画。P47 协议冻结、完整预算诊断与阶段验收仍须逐项审查。
