# 原生项目测试入口

2026-09-29。P59-04 增量实施；复合项仍 IN_PROGRESS，R10 保持 1/15。

后续引擎配方增量后的项目测试回归：
`artifacts/r10-native-test-execution-v1/run-e56nda/result.json` 通过，1,129 个
输入哈希复核；原有 17 个命名案例及人工/MCP 一致性保持。下文首轮证据
保留其原修订范围。引擎配方与项目测试的区别见
[随包验收配方](ROUND-10-INSTALLED-CAPABILITY-TESTS.md)。

## 问题与实现

原生项目曾在发现接口公开 `test.run`，但共享命令把它交给实时运行控制器，
实际返回 `NATIVE_STUDIO_COMMAND_UNSUPPORTED`。历史失败基线：
`artifacts/r10-native-test-admission-baseline-v1/run-ahUoLa/result.json`。
该基线记录的是旧修订，不是当前行为。

现在人工与 MCP 的 `test.run` 共用独立 NativeSessionHost。测试加载原生项目、
发送语义输入并在指定 Tick 读取原生组件/对象；不使用 legacy 模拟，也不
推进或替换活动预览世界。执行和异常清理都会关闭测试宿主；工作区关闭或
请求取消关联测试取消，同一 registry 拒绝并发测试。

测试格式由 [Schema](../../schemas/native-project-test.schema.json) 和
`parseNativeProjectTest` 定义：`native-project-test/1`，至少一个状态断言，
固定种子与有界 Tick。Tick 0 是初始状态；输入 Tick 0 在第一次更新前送入。
输入值保持到后续更新：持续输入 3，两次更新得到 x=6；第二次更新前设为 0
则得到 x=3。不会为满足测试而隐式清空输入。

支持组件整值/字段比较、存在性、跨 Tick 比较，以及对象存在性。
仅采集断言指定的状态，累计观察上限 8 MiB；定义 1 MiB、3,600 Tick、
1,000 断言、4,096 输入、每 Tick 256 输入。断言不通过返回 failed；未执行到
的断言为 unavailable。脚本异常保留源文件、系统与失败 Tick。

结果绑定测试内容哈希、原生执行修订和 session；不伪造全世界 stateHash。
既有持久测试报告供人工历史与 MCP `test.result` 使用；原生 observations/
assertions 可分页、按 Tick/对象筛选，摘要保留原生身份。模板技能新增按需
参考，安装描述符未提供该版本时不得套用新格式。

## 证据

冻结计划：[R10-NATIVE-TEST-EXECUTION-v1.json](R10-NATIVE-TEST-EXECUTION-v1.json)。
执行：`node scripts/check-r10-native-test-execution.mjs`。

- [真实原生及 MCP 结果](../../artifacts/r10-native-test-execution-v1/run-5QnMLk/result.json)：
  人工/MCP 相同修订与断言；另有 17 个命名案例，覆盖初始/最终/比较/存在性、
  数值输入复位、失败报告回读、六种无效定义、取消、并发拒绝、分页、普通
  2D/3D/mixed 模板，以及真实脚本异常。全程活动预览身份、Tick、组件值、
  SDK 工作样本不变。
- [独立复核](../../artifacts/r10-native-test-execution-v1/run-5QnMLk/verified-summary.json)：
  1,126 个输入哈希无变化，核对实际结果与负向案例，不只检查 PASS 标签。
- 定向 TypeScript 类型检查及 lint 通过。
- 原生测试技能结构检查通过；[六种初始化组合](../../artifacts/p38-project-knowledge-29zF2O/evidence.json)
  验证源码/搬迁模板的 2D、3D、mixed 都交付新参考，内容与模板源一致。

准备过程中的失败记录保留：无渲染宿主不能借用展示身份，现从原生观察回执
获取身份；无持久化能力的旧 manifest 不接受 yield 边界，现按能力选择；
数值动作使用 value 更新而非按钮 released。没有放宽引擎输入类型约束。

## 尚未覆盖

v1 限定单个运行世界；场景/存档边界明确失败，不产生实际存档副作用。
legacy 命令/replay/hash 定义、无断言冒烟、UI 几何断言不被静默接受。
跨场景/存档自动测试、画面/音频和真实窗口验证仍需相应执行路径。

项目测试不等于安装包内的引擎验收 recipe。八个缺失的已安装验收 recipe、
完整能力准入、AI 全旅程和 Player/性能资格仍未完成。该实现不将 P59-04
或其他复合验收项计为通过。
