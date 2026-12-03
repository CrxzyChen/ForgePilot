# 初始控制通知不冒充权威世界

身份：`engine-initial-publication-identity/1`，2026-10-17，修复前冻结。

当前实际普通 `StudioCommandRegistry.onRuntimePublication` 初次订阅立即发出
`stopped/generation0/sequence0/tick0`，同时生成临时 session ID 而没有
execution revision。`applyRuntimePublication` 正确拒绝该半身份，导致普通
音频控制入口在启动之前失败。原始通知和源码已保存于
`artifacts/engine-product/N06/initial-publication-before-CgyQGw/result.json`。

- 尚无 world 的初始 stopped 通知保留显式 generation/sequence/tick0，
  不携带 sessionId 或 executionRevision，不捏造修订来绕过校验。
- 第一个实际世界提交仍须同时携带真实 sessionId 和 executionRevision。
  原有缺失/半身份、跨会话、旧代际和旧 Tick 拒绝全部保留。
- 普通 registry 初次订阅、启动、停止、重开都须经生产 decoder；不得仅
  修改测试初始值或放宽生产校验。
- 这是控制层初始状态修复，不改变世界、SDK、音频时钟、求解器或设备合同。
  验证初始状态与真实音频/Workbench入口，再记录新项证据。
