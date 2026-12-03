# C05-A5 原生容器布局与尺寸适配

2026-11-05，实施前冻结。A5.1 行列容器先行；内容尺寸、自适应断点与完整 DPI 资格不由本步自动完成。

## 所有者与合同

源 `native-ui-document/2` 的 panel 可显式声明 `layout: {version:"native-ui-container/1", direction:"row"|"column", gap:0..4096, padding:[上,右,下,左], align:"start"|"center"|"end"|"stretch"}`。padding 每项 0..4096，容器必须 clip_children=true，不能同时为 fixed_list。其直接子节点必须声明 `layout_item:{version:"native-ui-layout-item/1",size:[宽,高],grow:0..100}`，尺寸每项 0..1000000。子节点 anchors_min/max 和 offsets 必须全部为零，防止两套定位同时生效；非容器子节点不允许 layout_item。未知版本、未知字段、null、非有限值、越界、非法拓扑一律拒绝。固定列表内部不接入容器布局；容器可分配固定列表自身矩形，其行仍遵循原列表规则。

原生 UI 是唯一矩形所有者，源顺序即布局顺序。容器内盒为外框减 padding，负空间归零。主轴以 size 对应值为最小占用，剩余正空间按 grow 比例分配；不足时不压缩，按容器边界裁剪。交叉轴 stretch 使用内盒大小，其他对齐使用声明 size，空间不足时起点不为负。gap 不计首尾。隐藏/禁用节点占位，状态变化不重新排布。嵌套容器按已编译拓扑自上而下一次解析，不做反复收敛；每条边最多处理一次，源/视口失效时才重新计算。容器 padding 与皮肤文字 padding 独立。

源版本选择不改变发布 DTO：现有 bounds/clipped 同时供绘制、命中、焦点使用。旧程序必须拒绝新增源字段，未选择源保持原行为。来源版本、源哈希、事务、glyph/paint/资源容量与失败退休保持。4096 节点、4MiB 源、坐标上限与65536源文字预算不增加；派生坐标超过既有上限时整次源/resize失败，保留上一有效状态。普通缩小引起空间不足只裁剪，不因负尺寸失败。逻辑像素布局不依赖 DPI、GPU 或游戏 Tick。

## 创作与清退

Studio 沿用文档草稿、原生准入、撤销/重做和保存。容器面板控制方向、间距、内边距和交叉对齐，子节点控制基准宽高与伸展权重。选择容器时用当前原生完整矩形捕获子节点尺寸，再清零旧坐标；转回自由布局时用当前原生完整矩形固化偏移并删除 layout_item。需要的矩形缺失则明确拒绝，不从浏览器裁剪外框猜测。

受管节点删除旧坐标编辑和拖动入口；复制不加偏移，新增节点形成合法 item。组件内部容器原样保留；导出受管根使用其声明基准尺寸生成独立根。插入容器的组件根必须具有明确固定尺寸，否则要求先在组件中设定，不静默猜测。不会增加第二套 JS 布局算法、每 Tick 编辑器任务或转发运行时。

## 事前失败基线与验收

旧版本只有锚点/偏移及固定列表，没有通用行列分配；完整旧源码与二进制见 `artifacts/c05-ui-text-flow-20261105/source-manifest.json` 和 candidate。新基线留于 `artifacts/c05-ui-container-layout-20261105/baseline.json`。验证非法版本/参数/拓扑、嵌套、伸展、溢出命中、隐藏不重排、文字按分配宽度换行、resize失败原子性及旧源兼容；实际 Editor 新建/切换/撤销/重开、窄窗口可达、组件边界；普通 Player/Studio 输入、真实画面、短时帧间隔与退出资源归零。短时功能通过不代表稳定60Hz，保留原忽略和未覆盖设备。

当前：IMPLEMENTING，未宣称验收完成。

A5.1最终状态：PASS_SCOPED，见 `artifacts/c05-ui-container-layout-20261105/REPORT.md`。A5.2、整体C05与稳定60Hz仍开放。

当前A5限定范围验收：PASS_SCOPED，见 `artifacts/c05-ui-viewport-adaptation-20261105/REPORT.md`。原生规则、实际Editor与普通双端通过；内容尺寸容器/完整DPI/整体C05/稳定60Hz未认领。
