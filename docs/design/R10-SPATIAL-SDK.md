# R10 空间快照查询合同（开发中）

Rust/QuickJS空间世界与显式`native-project/6`项目加载已实现；模板提供可选类型声明，SDK发现报告最低清单版本6。独立开发Player已有三进程/Studio一致性和真实GPU窗口证据；默认新建预设仍使用/3，性能及发布资格尚未验收。归属P60-01。

启用方式：在原生项目清单中显式选择`native-project/6`，沿用/5对象层级与Prefab合同。加载器将空间模式`shape2d-snapshot/2`写入编译程序；进程与嵌入式程序入口均识别该模式。恢复时空间模式必须与源清单匹配，不能把版本5空间检查点恢复到/5项目。

`ctx.querySpatialSnapshot(request)`仅出现在显式空间世界，绑定限当前回调，不能跨回调或关闭后使用。同Tick内各回调读取最近一次整Tick提交的空间状态，组件写入和结构安全点不改变此快照。已在当前Tick销毁的对象可能仍被返回；结果ID是快照身份，不保证当前组件存在。这不是即时物理查询。

```ts
type Vec3 = [number, number, number];
type SpatialFilter = {
  layers: number; // uint32; current shape2d mask is 1
  include_disabled?: boolean; // default false
  include_hidden?: boolean; // default true
};
type SpatialQuery = (
  | { kind: 'region'; min: Vec3; max: Vec3 }
  | { kind: 'nearest'; point: Vec3; radius: number }
  | { kind: 'ray'; origin: Vec3; direction: Vec3; length: number }
) & { limit: number; filter?: SpatialFilter };
type SpatialSnapshot = {
  snapshotTick: number;
  hits: Array<{ object: string; distance: number }>;
};
```

limit为1至256整数；省略filter表示全层、排除禁用对象、包含隐藏对象。区域使用闭合AABB，按ID排序，distance为0；最近查询按点到盒距离再按ID排序；射线方向归一化，按盒入口距离再按ID排序，不表示精确网格命中。最多返回limit项，无分页或总数承诺。有限坐标绝对值、半径及长度上限1e9，方向范数须大于1e-12；额外字段、错误类型、非法数值和范围拒绝。

使用引擎常驻树，无整世界复制或JSON文本往返；参数有通用SDK深度/节点/字节预算，结果最多256项且与内部状态隔离。高度重叠时最坏访问O(N)节点，结果堆成本O(log limit)。不承诺任意负载固定耗时。

树工作计数仅供宿主诊断，不进入玩法脚本：恢复时树布局可能变化，计数不能参与权威状态决策。空间语义修订为`native-spatial2d/2`，检查点版本5；旧空间修订因身份不符拒绝，非空间版本3/4保持原身份。

冻结验证采用`docs/testing/R10-NATIVE-SPATIAL-SDK-v2.json`。v1向脚本返回计数的草案被v2取代，原因是恢复确定性；未降低预算。

显式 `native-project/7` 选择 `bounds3d-snapshot/1`，复用同一查询函数与快照语义。
该版本沿用 /5 对象与 Prefab 合同，允许声明 `core:transform3d` 和
`spatial:bounds3d` 引擎组件；旧清单拒绝这两种原生 builtin。
每对象至多一个查询体，min/max 为有限、有序的局部 vec3，绝对值不超过 1e9，
layers 为 u32；完整世界仿射变换生成世界 AABB，随受影响对象增量更新。
检查点 7 在另一进程重建三维变换与索引；恢复时源空间模型必须相同。
`component.types` 的 `data-and-spatial-3d` 表示变换与显式查询体可用，
不自动提供网格边界、物理碰撞或可见几何。额外选择三维渲染组件后，当前可用
基础立方体、颜色/粗糙度与相机；范围及独立 Player 证据见
`../testing/ROUND-10-NATIVE-RENDER3D.md`。默认模板保持 /3。
空间项目回归见 `R10-NATIVE-SPATIAL3D-PROJECT-v3.json`；完整资源与渲染范围、
自动边界及性能资格仍未完成。
