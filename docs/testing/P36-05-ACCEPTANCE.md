# P36-05 交互、性能与资源释放验收

状态：通过。执行者为实现 Agent 自动化验证，不是独立观察者。
P35、P36 共完成 10/40 产品项；P37–P40 未验收。

## 源码与执行证据

固定源码快照 `artifacts/r5-release-source-UGicFZ/SOURCE-SNAPSHOT.json`：

- commit：`f58b43ce6bfe40e4145c53a466ccb144f8144124`
- 内容 SHA-256：`3242e2543b20d7b90eb59d68565d494809aa31999f6d437de5f0650b62c32852`
- npm ci、内核构建、`npm run check:p36:model-editor` 通过。
- 原生报告：`checkout/artifacts/p36-model-document-ui-Dy2FnV/report.json`。

该快照的首次全量检查因两份旧验收文档格式失败，未冒充通过。
在根工作区格式化对应文档后，`npm run check` 完整退出 0，日志
`artifacts/r6-p36-final-full-check.log`。逐文件哈希核对 `studio/` 与固定
快照差异为 0；产品和专项验证代码一致，文档修正不改变实现。

全量检查生成的 ZIP SHA-256：
`8e1f5575d78a8358d58fd50fd2852344d0acb63e3975216b638b4c17cd25f29f`。
解压干净启动、便携卸载、用户数据保留、旧 Tank 排除均通过。
这不是 P40 的最终干净源码/独立验收发行版；不覆盖尚未完成的后续能力。

## 验收映射

- 主题：实际 Chromium 计算样式检查，10px 控件、28px Gizmo 命中区，保留 Midnight Workshop。
- 键盘：树方向键、多选、Ctrl+A、Ctrl+Space、Escape、Gizmo 方向键、单次撤销与保存一致。
- 尺寸：960×640、150% 缩放，无根面板溢出，缩放中取消变换不提交。
- 性能：250 部件、100000 三角面、16 材质；20 次原生框选释放反馈 P95 29.6ms；框选 DrawFrame / Display::FrameDisplayed 间隔 P95 24.472 / 24.304ms。
- 多选变换：移动/旋转/缩放均通过输入到完整 WebGL 提交 P95 ≤100ms、提交与 Chromium 展示帧间隔 P95 ≤33ms。原始样本及有界 trace 保留在固定快照报告目录。
- 资源释放：十次切换源文件/模型视图，离开时 GPU buffers/programs 为零，返回时分别为一；真实上下文丢失与 Worker 故障可重试恢复。

机器为 i7-12700H、20 逻辑处理器、约16 GiB，Electron 44.1.1。
性能结论仅覆盖该机器与参考负载，不代表物理输入到显示器出光延迟或
其他硬件性能。FrameSubscriber 的30fps采样限制不用于本门禁；使用
起止标记限定、进程身份明确的 Chromium trace。

独立 A–F 观察、内置 Copilot 完整制作、外部模型导入、资源发布、
任意网格 Player 与最终发行验收仍属于后续阶段，不因 P36 完成而通过。
