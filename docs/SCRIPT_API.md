# Game SDK

Game SDK 是唯一正式玩法 SDK，契约 `game-sdk/2`。导入 `@aigame/sdk`，上下文为
`GameContext`，执行后端为 `game-runtime`。旧 SDK、历史项目和自动兼容已移除。
权责见 [ADR 0028](architecture/0028-single-game-sdk-and-engine-ownership.md)。

安装声明：[game-sdk.d.ts](../sdk/game-sdk/game-sdk.d.ts)。项目副本为
`scripts/game-sdk.d.ts`；`script.api` 读取安装版本，项目副本不能扩展引擎能力。
用 `runtime.sdk.describe` 查询方法、成本、限制、能力选择和内容版本要求。
发现不代表性能验收，保留 `NOT_EVALUATED` / `NOT_BOUND` 状态。

`scripts/runtime.json` 的 `game-project/N` 清单声明模块、顺序系统、组件实例写权限、
对象命名空间、输入类型、种子和可选资源/物理/导航/动画/音频/UI/保存能力。
新项目默认 2D `/6`、3D `/7`、混合 `/8`。

```ts
import { defineSystem } from '@aigame/sdk';

export const progress = defineSystem({
  onFixedUpdate(ctx) {
    const previous = ctx.getState() as { updates?: number } | null;
    ctx.setState({ updates: (Number(previous?.updates) || 0) + 1 });
  },
});
```

`defineSystem` / `defineBehavior` 注册同步 `onFixedUpdate(context)` 或
`onEvent(event, context)`。长期状态进入组件或系统状态，不能依赖模块局部变量跨 Tick
保留。环境是受控 QuickJS，没有 Node、直接文件/网络I/O、墙钟和线程。显式选择的`ctx.network`是Runtime管理的有界复制命名空间，不提供socket或任意RPC。

| 能力面 | 使用与边界 |
| --- | --- |
| 组件 | 语义对象/组件实例 ID；字段读写、批量访问、作用域视图、启用状态和按类型分页查询。写后视图失效，回调后句柄失效 |
| 生命周期 | 受权实例化、结构变更、销毁，在回调安全点提交；Prefab、层级和能力选择以清单为准 |
| 状态/事件/输入 | 系统状态、设种随机数、固定 Tick、语义动作、下一 Tick 有序事件；空输入不自动释放动作 |
| 空间/物理/导航 | 引擎提供查询与运动请求；脚本选择游戏目标。混合空间查询必须指定维度 |
| 动画/音频/UI | 参数、时钟、声音状态、UI 状态及表现请求；检查能力选择和 Studio/Player 交付范围 |
| 保存/场景 | mailbox 请求、保存结果与场景请求；组件状态不是磁盘存档，宿主支持单独证明；联网会话显式拒绝在线保存、加载和场景替换 |
| 联网复制 | `game-project/10`显式选择`network-session/1`并要求`server:network-session`合同1；Host绑定后才提供`ctx.network`的status/read/publish/send/messages。固定一权威端/一客户端、最多16个字段/意图；只有预声明系统可写，成功Tick提交后发送，回调外失效；普通Player/Studio支持，无头联网未提供 |

详细签名、参数上限、可见性和成本以安装声明及发现接口为准，不维护第二套声明。
组件回滚不证明求解器或保存 I/O 回滚，失败会话不能冒充可继续状态。

AI 与人工使用同一语义创作工具：提案、预览、校验、有效授权、应用、审计和精确创作
撤销。性能由 [ADR 0027](architecture/0027-framework-owned-runtime-performance.md)
约束，游戏无需自行补做引擎的普通高频计算。

联网的传输、会话、Runtime权限、Host配置、发现状态及实际三平台验收范围见[N13-01合同](development/contracts/N13-01-NETWORKING.md)。`runtime.sdk.describe`列出可选`ctx.network`命名空间的版本、能力要求、成本和可见性；选择可用不代表Host已绑定或设备/性能资格。
