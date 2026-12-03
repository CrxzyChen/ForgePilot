# R10 Studio 原生动画资源预览链路

2026-09-28。合同：[R10-NATIVE-ANIMATION-PREVIEW-v1.json](R10-NATIVE-ANIMATION-PREVIEW-v1.json)。

## 实际缺陷与修复

此前 Player GPU 投影已通过，但 Studio 视口调用的
`buildAnimationResourcePreview` 仍通过 `animationProjectDependencies`
要求旧版 asset-manifest 中的 editable model-recipe 注册。以普通原生
1/4/8 材质夹具和空旧注册表复现，报 ANIMATION_DEPENDENCY；原生资源目录
及动画源合法也无法生成视口资源。因此不能从此前两端 Rust 截图推断实际
Electron 资源加载已正常。

版本 `1.8.0` 现在使用 `native-animation-preview-source.ts`：从原生资源
目录检查网格身份、哈希，再校验有界动画源、播放状态及 skin 引用。实际
GLB 仍经既有资源预览器验证字节哈希，要求 transformsBaked，核对 part
及每个语义顶点的蒙皮影响，输出相同内部 GPU 缓冲协议。该版本的权威是
原生源和资源目录，不再要求旧可编辑模型注册。

清单、资源目录、动画源与 GLB 都进入回执；准备结束及父进程交付前核对
修订。旧绑定仍走原 editable-model 来源校验。`1.8.0` 携带尚未准入的
约束、形变、动画 LOD 或骨骼 LOD 请求时明确拒绝，不隐式扩大支持面。

## 已验证

`python -X utf8 scripts/check-r10-native-animation-preview.py`：
`artifacts/r10-native-animation-preview-v1/run-p78ry9ks/result.json` PASS。

- 1/4/8 材质共 13 个独立网格资源，直接准备与真实预览子进程生成的
  蒙皮缓冲逐字节一致，父进程使用生产 `verifyModelQueryReceipt` 验证。
- 每项资源验证非空顶点、128 字节顶点布局、源修订和部件数据。
- 逐一修改所有回执依赖，父进程均拒绝过期结果；恢复后继续其他检查。
- 错误网格哈希、资源 ID、skin、源哈希、未准入高级参数，以及正确源
  哈希但不匹配的语义顶点映射均拒绝。
- 旧 `/1.3.0` 绑定在缺少旧模型注册时继续拒绝，未放宽旧版本来源要求。
- 定向严格 TypeScript 检查通过。源码、执行器与实际 Player 检查器二进制
  哈希在运行前后核对一致。

初次 runner `run-wgmw7r5w` 的失败是断言查找顶层 code，而
ModelDocumentError 使用 diagnostic.code；过期回执实际已拒绝。修正断言后
重跑完整矩阵，生产拒绝逻辑未改。

此处验证实际视口资源准备和 Worker/父进程回执链。后续独立 Electron 中的
生产 WebGL 渲染检查已通过，见[画面证据及边界](ROUND-10-NATIVE-ANIMATION-WEBGL.md)；
仍不代表完整 Studio shell 交互旅程。高级动画子集、动态生命周期、输入、整帧性能与 AI 制作
旅程继续待完成；P61-03 及 R10 总体状态不变。
