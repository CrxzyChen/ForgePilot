# R10 启动输入绑定的有界异步读取

合同：[R10-NATIVE-INPUT-BINDING-READ-v1.json](R10-NATIVE-INPUT-BINDING-READ-v1.json)。

启用存档的 Studio 原生启动原先在主线程 `readFileSync` 整个
`input/actions.json`，解析后才检查 256 个动作上限。文件字节数无界，
异常大文件能在建立会话期间阻塞调度或分配过多内存。

现在 `readNativePhysicalActions` 使用异步文件句柄；先检查普通文件及
1 MiB 上限，再分配最多文件大小加一字节的缓冲，读取后核对长度和
文件大小，始终关闭句柄。JSON 解析仍在主线程，但输入已受字节预算
限制。此读取只发生在冷启动，不进入 Tick。

256 动作、重复 ID、动作声明和绑定类型校验保留；只有具有绑定的
number/boolean 动作进入物理输入同步集合。无效 JSON 统一返回
NATIVE_PLAYER_INPUT_DECLARATION。异步读取后、发布会话前重新核对
generation，过期启动通过既有 catch 关闭新会话；未扩大切换时的输入
声明范围，也未声称本轮已解决不同场景输入声明的完整合同。

## 证据

`node scripts/check-r10-native-input-binding-read.ts`：
`artifacts/r10-native-input-binding-read-v1/run-CZHYqV/result.json` PASS。

- 三次重复验证正常选择、恰好 1 MiB 的合法文件、空/损坏/超限文件、
  非法记录、重复/未声明动作、无效绑定与动作数超限。
- 真实 Studio 存档控制回归通过：
  `artifacts/r10-native-studio-save-control-v1/run-bdPWrh/result.json`。
- 执行前后源码、完整本地运行依赖和二进制哈希一致。
- 定向严格 TypeScript 检查通过。

未测量 OS 输入延迟，也未对全部取消竞态、场景输入合同或当前 Release
性能作出资格结论。P59-03 未验收，R10 保持 1/15。
