# Player 诊断桥容量

`engine-diagnostic-bridge-bounds/1`，实现前冻结。

普通 Electron IPC 已验证工作区身份、8 KiB 请求与 1 MiB 返回，但没有限制同时等待的调用。新增以 registry 所有者为键的三个独立名额：普通诊断操作、stop、status，各 1 个；不排队。重复调用在执行前返回 `PLAYER_DIAGNOSTIC_BRIDGE_BUSY`。stop 和 status 不因普通操作阻塞而失去准入机会，具体底层操作仍遵守原有控制协议。

桥等待上限 75 秒：覆盖现有准备 60 秒加连接 8 秒，另留 7 秒返回处理空间；不缩短或放宽底层期限。到期返回 `PLAYER_DIAGNOSTIC_BRIDGE_TIMEOUT`，不声称操作取消、进程退役或设备释放。底层 promise 未完成前保留名额，拒绝重复启动；迟到成功不返回给已超时调用者。底层结束（包括失败）才释放名额。旧所有者不能清除新所有者名额。使用 WeakMap，不维护无界历史。

保留原工作区与单次字节校验。验证包含阻塞操作下大量并发拒绝、独立停止/状态通道、75 秒实际期限及迟到完成、同步/异步失败释放、工作区切换、普通 Electron preload/registry/Player 交付。超时不是物理设备资格或用户进程终结证明。
