# P50 时间轴与动画编辑验收

2026-09-19：五项基线通过，阶段进入 validation。此记录不是负责人验收或发布批准。

| 条目 | 实现及直接证据 |
| --- | --- |
| P50-01 | 片段、轨道、播放头、逐帧、播放和蒙皮观察。p50-timeline-full-pvcikS 实际 Workbench 验证；保存源哈希保护、独立源绑定见此前 P50 记录。 |
| P50-02 | 关键帧新增/删除、插值与裁剪。p50-key-edit-u62OQm、p50-clip-trim-Y2DObh 为共享/MCP 验证；p50-timeline-full-pvcikS 为实际编辑和撤销；p50-edited-native-6sRpze 为编辑后原生绘制。 |
| P50-03 | 状态/参数/条件/过渡、分层/遮罩/混合树表单编辑。p50-machine-full-342cKJ、p50-layer-full-VcHekC；原生推进 p50-machine-edited-native-NuzPLZ、GPU 顶点 p50-layer-edited-native-ML9ugH、实际绘制 p50-definition-draw-K8CWmY。 |
| P50-04 | 骨架、局部轴、单周期根平移轨迹、GPU 蒙皮边界十二边及骨骼顶点权重。p50-timeline-full-4sdNYo 验证 0/0.5/1 着色、切换与恢复；pvcikS 覆盖当前集成版本。截图已查看。 |
| P50-05 | 人机使用共享预览与 ChangeSet；持久历史支持多步撤销/重做、取消、待确认提案跨重开。p50-machine-full-342cKJ 检查各步完整文件字节；p50-machine-edit-z3e92t 验证真实 MCP 重做预览后外部修改拒绝、外部内容保留。 |

代码证据位于 studio/animation、studio/electron/renderer/Animation*、共享命令与 Engine MCP；
每项实际产物位于上述 artifacts 目录。使用有来源记录的通用机器人测试资产，不依赖具体游戏。
TypeScript、相关定向 lint、裁剪解析值/旋转误差检查、近远裁剪及完整编辑器交互检查通过。
失败证据保留，包括漏识别通用文件写事务的 XRTjqO 和权重分布相同导致测试比较失败的 5WyDDr。

限制：旋转裁剪提供测量误差而非连续无损证明；外部事件和运行检查点不会自动迁移。
状态机为表单编辑而非自由拖拽节点画布；根轨迹为源片段单周期平移，非碰撞后世界运动。
历史面板仅操作当前文件的单文件事务，跨文件事务仍使用全局 ChangeSet 审核。
权重绘制编辑、IK、重定向、变形目标和性能交付属于 P51/P52，尚未完成。
未打包、部署、发布或重启用户活跃客户端。
