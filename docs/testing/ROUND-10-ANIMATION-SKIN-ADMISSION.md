# R10 动画资源与共享时钟绑定准入

合同：[R10-ANIMATION-SKIN-ADMISSION-v1.json](R10-ANIMATION-SKIN-ADMISSION-v1.json)。

`studio/runtime/native-animation-skins.ts` 是冷编译步骤，后续已在普通加载器
激活，见[接入与两端投影证据](ROUND-10-NATIVE-ANIMATION-PROJECTION.md)。
以下描述本次准入检查本身的范围。
输入 `native-animation-skins/1` 包含有界 bindings，每项以语义 object/component
标识目标网格对象，并指定 instance、sourcePath、sourceHash、skinId。
同角色的多个网格对象可以引用同一实例，输出相同 clockObject/clockComponent。
不会给材质部件生成独立播放时钟或采样姿态。

编译复用现有 `parseAnimationSource` 验证动画内容，核对完整片段 ID/时长目录、
播放速率、蒙皮及已准入的网格资源身份；拒绝重复目标、占用组件地址和不存在的
实例/对象。每个目标恰好有一个启用的 `render:mesh3d`。资源本体由调用方现有
资源准入负责，当前测试不声称验证 GLB 解码、顶点映射或真实渲染。

每次编译对每个动画路径只读取和解析一次；最多 16 个源、每源 4MiB、总计
64MiB、4096 个绑定。读取必须使用调用方按修订追踪的项目 reader；无全局
路径缓存。输出是派生 `render:animation` 平面组件、固定 schema 及需合并的
引擎写保护策略。全部输入检查成功后才返回，不修改调用者场景或组件数组。

## 验证

`node scripts/check-r10-animation-skin-admission.ts` 使用既有中立动画夹具的
1/4/8 材质版本，均有两个角色。2026-09-28 结果：
`artifacts/r10-animation-skin-admission-v1/run-SOimXm/result.json` PASS。
各组源读取/解析均为 1 次，输出 2/8/16 个绑定，时钟引用按角色共享且隔离。
每组八项拒绝检查覆盖源哈希、缺失蒙皮/实例、越界路径、重复绑定、组件地址
冲突、片段目录不一致及未准入网格。定向 TypeScript 检查通过。

本报告原始检查时尚未在普通加载器中激活。当时仍需两端增量投影、受保护绑定的完整恢复、
渲染消费端动画源哈希核对、Player/GPU 图像验证及默认 `/2` 选择接入。
当前结果不是画面通过证据，也不满足 P61-03；原有高级动画、事件、根运动、
挂点和动态生命周期目标保持不变。
