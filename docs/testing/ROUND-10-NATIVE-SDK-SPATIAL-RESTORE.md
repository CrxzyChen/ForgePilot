# 空间诊断的自动恢复与场景替换

2026-09-29；P59-02/P59-04 增量，非完整资格。

按 `R10-NATIVE-SDK-SPATIAL-RESTORE-v1.json` 执行真实 Studio owner 命令，
普通 /6、物理 2D /6、物理 3D /7 三类项目，Debug/Release 各三轮，共 18 例。
游戏脚本每 Tick 执行一次合法和一次被拒绝的空间查询，通过语义输入请求
存档、读档、切场景和失败；没有直接改写宿主计数或手工调用恢复替代 SDK 路径。

当前证据：`artifacts/r10-native-sdk-spatial-restore-v1/run-EW6otY/result.json`，
18 例 PASS、162 份诊断；同目录 verified-summary.json 独立核对组合完整性、
诊断序列、三个世界身份、存档版本、恢复状态与全部 1209 个输入哈希。

每例观察到的计数为 4、6、8、2、2、4：连续运行累积；自动读档和场景替换
产生新会话，执行前为 NOT_SAMPLED，执行后从 2 开始；失败 Tick 增加实际
工作但不推进 Tick，停止后为 NO_SESSION。物理变换在恢复时等于保存状态，
下一 Tick 等于原世界的对应续跑。普通自动存档使用 scene-aware dataVersion 2，
物理存档使用完整 solver dataVersion 3；读档不改变存档字节。

已执行 `cargo build --locked --release -p ai-game-script-host --bin native-runtime`，
Debug 和本次重建的 Release 都进入矩阵；这是仓库构建验证，不是安装发布。
新增脚本格式与 lint 检查通过。

保留准备阶段失败：run-CE40aR 调用了 live adapter 不提供的 runtime.start，
改为 runtime.run；run-KGyX3D 保留了与新输入声明不一致的模板键位，改为
本自动化夹具的空物理绑定；run-JfVJu9 错将自动 mailbox/2 存档预期为手动
格式 1，依据实际合同改为格式 2。未放宽产品验证，也未改变性能预算。

非目标：本检查不证明空间索引复杂度、内存、帧率、OS 输入延迟、独立 Player
或全物理求解器验收；也不将 18 个诊断案例计为 R10 独立验收项完成。
