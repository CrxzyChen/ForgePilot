# R10 异步启动准备阶段的会话所有权

合同：[R10-NATIVE-STARTUP-OWNERSHIP-v1.json](R10-NATIVE-STARTUP-OWNERSHIP-v1.json)。

输入绑定改为异步读取后，原生宿主已打开、但会话尚未发布的阶段存在
所有权空隙：stop 只关闭已发布会话并等待打开 Promise；该 Promise 此时
已经完成，元数据读取仍挂起。旧启动虽最终被代际检查拒绝，但关闭返回
时原生进程仍存活。

修复增加独立的 preparingSession 所有权。宿主打开后立即登记，stop
清空并关闭该宿主；元数据准备结束通过身份比较清理，不触及后来启动的
会话。成功后转为已发布会话。原代际检查、失败关闭及原子发布顺序保留。

## 验证

命令：`node --experimental-test-module-mocks scripts/check-r10-native-startup-ownership.ts`。

- 失败基线 `artifacts/r10-native-startup-ownership-v1/run-raJHpA/result.json`：
  stop 返回后旧 PID 仍存活，断言失败。测试 finally 释放屏障并关闭宿主，
  未遗留该失败基线进程。
- 修复后 `artifacts/r10-native-startup-ownership-v1/run-4wueLc/result.json`
  PASS：停止、重启各三次，旧 PID 在释放元数据屏障前已经退出；释放后
  旧启动返回 RUNTIME_SESSION_STALE，会话 ID、代际和状态不被覆盖。
  重启的新会话可继续运行到 Tick 2。
- 输入绑定及真实 Studio 存档控制回归：
  `artifacts/r10-native-input-binding-read-v1/run-OGEoq0/result.json` PASS。
- 定向严格 TypeScript 通过，检查前后源文件和二进制哈希一致。

测试仅在元数据函数返回处设置确定性屏障；实际读取仍执行生产函数，
原生宿主、停止、重启及进程退出均使用真实实现。Node 实验性模块替换
只用于测试，未向生产接口添加注入参数。本轮不证明 OS 输入延迟、任意
文件系统取消、全部并发交错或长期内存资格。P59-03 未验收，R10 仍 1/15。
