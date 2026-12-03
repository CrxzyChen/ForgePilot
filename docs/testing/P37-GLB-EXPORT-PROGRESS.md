# P37 GLB 产物基础进展

状态：基础导出器及独立格式校验通过，不勾选 P37-01 或 P37-02。
执行者：实现 Agent；不是内置 Copilot 或独立观察者。

`studio/model/model-glb.ts` 将已校验 Recipe 构建为自包含 GLB 2.0，
保留部件名称、稳定语义 ID、阵列实例身份、位置、法线、UV 和不透明
底色材质。几何由确定性构建器烘焙世界变换，导出节点不重复施加变换；
源配方继续作为权威。导出函数无文件写入、不发布资源，不承诺还原
源参数树。空模型及当前未支持的透明材质明确拒绝，不静默丢失透明度。

导出返回实际 GLB 字节 SHA-256、源哈希、几何哈希、导出器版本及
构建适配元组。实际字节哈希与几何哈希分开，供下一步资源记录使用。

## 已执行

- `npm run check:p37:glb-export`：GLB 头/块长度/对齐、索引、float32 属性及包围盒、UV/法线、中文名称、实例语义身份和重复字节一致性通过。
- 官方 Khronos `gltf-validator` 2.0.0-dev.3.10 对 box、plane、sphere、cylinder、凹轮廓 extrusion 输出各执行独立校验：错误和警告均为零；故意越界的索引被拒绝。
- `npm run typecheck`、`npm run lint` 通过。
- `npm ci --dry-run --ignore-scripts --no-audit --no-fund` 通过，锁文件同步。
- `node scripts/check-p35-model-geometry.ts` 通过：五类几何、七负例、20次重复及三个子进程；250部件/100k三角面/16材质构建 P95 139ms（本机本次）。

格式依据：[Khronos glTF 2.0 规范](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html)。
独立校验器：[Khronos glTF Validator](https://github.com/KhronosGroup/glTF-Validator)，
Apache-2.0，仅开发依赖，许可说明已补入 THIRD-PARTY-NOTICES.md。

## 尚未完成

资源清单/导入设置/来源记录的原子发布、陈旧产物阻断、回滚、UI/MCP
接线、底色贴图、导出重导入、外部样本、运行时与游戏包尚未验收。
此次未运行全量 npm run check；上一轮全量证据不覆盖这个新导出器。
不会以格式校验替代真实资源和运行时验收，也不收窄 R6 原定范围。
