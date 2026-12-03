# P36-02～04 模型编辑器验收

状态：P36-02、P36-03、P36-04 通过。P36-05 未关闭；整轮未完成。
执行者：实现 Agent 的自动化验证，不是独立人类观察或内置 Copilot 制作。

## 固定源码与全量证据

- 源码提交：`4f6aa6ef5394f0518e28313bccaabdfc1b6fe691`。
- 内容 SHA-256：`36eead80ca79030fb7dde7d51e01a95eedce5eb4ed3ded0b50810b45d52cd39d`。
- 快照：`artifacts/r5-release-source-rZySBR/SOURCE-SNAPSHOT.json`。
- `npm run check:p36:model-editor` 和 `npm run check` 均退出 0；对应快照目录的 `p36-editor.log`、`full-check.log`。
- ZIP SHA-256：`139fe4d4c04ff9a1fdcddc4f29a7f439abbaec3d1549eac4962dcec5c21ddd51`。解压干净启动、便携卸载、用户数据保留及旧 Tank 排除均通过。
- 固定快照原生报告：`checkout/artifacts/p36-model-document-ui-S4xuIE/report.json`。

补充原生证据：`artifacts/r6-p36-navigation-editor-gate.log` 与
`artifacts/p36-model-document-ui-FuS6Co/report.json`，组合门禁退出 0。
逐文件比较根工作区 `studio/` 与固定快照，差异仅有
`electron/model-preview-verification.ts`、新增
`electron/model-preview-recovery-verification.ts` 两个验证文件；模型、
Renderer、Workbench、Inspector 等产品实现相同。补充测试不冒充已经
进入上述 ZIP；它验证同一实现的原生导航和故障恢复，类型检查/lint 通过。

## 验收映射

| 项目   | 实际检查                                                                                                                                                                                              |
| ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P36-02 | 真实网格和 Orbit 帧变化；原生右键平移及滚轮缩放均改变画面而不修改源；轴向观察、尺寸、三角形拾取、穿透框选、聚焦、多选变换、每次手势单次撤销。270 个轴拖动案例与 54 个变换逐顶点对照通过。             |
| P36-03 | 部件创建/复制/删除及父子树键盘操作；材质替换、参数绑定/求值/解除及引用删除后精确撤销；模型语义 ID/源修订经真实 Composer→IPC 传输。上下文测试是协议夹具，供应商调用数为 0，不代表 P38 的完整工具编排。 |
| P36-04 | 空模型与预览状态；真实 WebGL 上下文丢失后进入失败态，重试使用新 Canvas 恢复；受控 Worker 失败、挂起任务取消、重试成功且源不变；磁盘外部修改保留草稿，显式重载清理旧历史，陈旧保存回执被拒绝。         |

## 连贯制作切片

从“新建模型”开始，仅通过部件按钮/Inspector/保存控件制作桌面、四腿、
三抽屉和三把手共 11 部件；文件接口只用于只读核验。加宽桌面不改变
其他部件，只修改第二把手，一次撤销逐字节恢复。
固定快照切片最终源 SHA-256：
`f8d7a55b357ee92ef9abd3cb49e0f8ba85435c9d58ba051c78628b92cc9e807e`。
稳定 ID 在新建时生成，因此不同独立制作运行的源哈希不要求相同。

## 限制与后续

P36-05 保持未完成：已有 250 部件/100k 三角面/16 材质 Orbit 提交延迟
采样、960×640/150% 及十次 GPU 释放证据，但不将 Orbit CPU/GPU 指令
提交等同所有 Gizmo/框选的完整交互呈现延迟。
资源发布、场景引用查询、外部模型导入、游戏 Player 任意网格与完整
Copilot 编排属于 P37/P38；A–F 独立观察仍为 NOT_RUN。
