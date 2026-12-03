# P36 角度编辑控件增量

日期：2026-09-07。开发 Agent 自动化验证，不是独立验收。

- Model Inspector 默认使用局部内禀 XYZ 角度，支持切换精确 XYZW 四元数。源文件仍按既有合同保存归一化四元数。
- 界面显示角度舍入到小数点后六位；只有用户改值时才提交，查看或切换输入方式不重写源数据。万向锁附近允许显示等价角度，不宣称 Euler 数值表示唯一。
- 共用 `model-rotation.ts` 负责转换；修改复用语义命令、worker 校验和草稿历史，不新增文件写入旁路。
- `npm run check:p36:model-rotation` 通过 280 组姿态、四元数正负等价、正负 90 度、圈数归一化和非法输入检查。
- `npm run check:p36:model-document-ui` 通过：实际输入 Y=45 度，读取保存文件并验证正确归一化四元数；切换精确输入再切回不产生脏标记；取消、重载、丢弃后重开门禁仍通过。报告 `artifacts/p36-model-document-ui-5QLVPG/report.json`；日志 `artifacts/r6-p36-rotation-ui.log`。
- `npm run typecheck`、`npm run lint` 通过。`artifacts/r6-p36-rotation-full-check.log` 的完整回归失败：发布检查检测到准备/构建期间源码发生变化。该次结果不能作为固定源码的发布通过证据；后续 Gizmo 增量需重新冻结源码回归。

沿用 Studio UI skill 的现有字段/选择框，未更改主题。960×640、1.5 DPR 的实际截图已检查；层级 2、表面 2、文字 1、状态 2、完成度 1，共 8/10。参数复合字段仍为 JSON，需继续改善。

这不是视口 Gizmo 完成。框选、拖动单事务、友好参数引用和模型资源/游戏闭环仍待推进。P36 不提前关闭，R6 保持 5/40。
