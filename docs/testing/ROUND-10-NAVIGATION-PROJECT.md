# 普通原生项目的导航接入

2026-09-28。ED-09 开发增量；冻结输入见
[R10-NATIVE-NAVIGATION-PROJECT-v1.json](R10-NATIVE-NAVIGATION-PROJECT-v1.json)。
P61-02 保持未验收，qualification 为 NOT_RUN。

`native-project/7` 和 mixed `/8` 在选择 3D 场景物理后，可通过
`navigation: {version: "native-scene-navigation/1", source: "navigation/main.json"}`
选择导航源。源文件遵循 `schemas/native-navigation-source.schema.json`，
保存几何、生成配置及稳定代理/body 绑定；生成后的网格不是创作权威。
编译器验证胶囊尺寸、居中碰撞体、运动类型、重复绑定及几何合法性。
源文件进入依赖闭包；几何、配置、身份或代理参数修改均使项目修订和
缓存定义失效。脚本使用共享声明中的 navigate、cancelNavigation、
readNavigation，发现合同同时要求对应版本、物理维度与能力选择。

执行 `node scripts/check-r10-navigation-project.ts` 通过，记录：
`artifacts/r10-navigation-project-v1/run-VdUs29/result.json`。

- 从普通 3D、mixed 模板新建两个项目，严格编译实际 TS 游戏脚本。
- 每个项目启动三个实际原生进程，以 1、8、8 Tick 批次推进 501 Tick。
  脚本先绕固定墙抵达，再取消并换目标；抵达状态和 0.15 位置容差通过，
  三次最终组件状态精确一致。不是仅构造底层编译程序的测试。
- 验证源身份、配置、几何与代理参数的缓存失效；错误索引、退化几何、
  未知字段、重复代理/body、未知或非运动学 body、碰撞体偏移、尺寸不足、
  非法配置、缺失文件及逃逸路径均拒绝。旧清单和 2D 求解器不能启用导航。
- 未选择能力的项目不编译导航；发现返回 requires-capability-selection。
  验证器记录执行器、源文件、后端与实际宿主二进制哈希，并检查运行期间稳定。

SDK 发现、MCP 一致性及独立发现模块打包检查通过：
`artifacts/r10-native-sdk-description-v2/run-rN1tGG/result.json`。
发现测试更新显式能力清单，保留未选择时不得宣称可用的断言。
本次入口的定向 TypeScript 检查通过；此前全仓检查仍有示例脚本类型冲突
及两个渲染夹具缺少 sourceReads，未将全仓检查声明为通过。

首次项目执行记录 `run-i3iXEN` 在创建第二个项目时失败：测试未关闭
ProjectManager 的当前项目。修正测试生命周期后通过，没有放宽运行断言。

动态障碍游戏 SDK 随后接通，见[专项证据](ROUND-10-NAVIGATION-OBSTACLE-SDK.md)。
独立 Player 执行和窗口呈现随后通过[定向验证](ROUND-10-NAVIGATION-PLAYER.md)。
仍缺导航与完整物理磁盘存档、实际 Studio 渲染/窗口输入
与 AI 制作旅程，以及代表规模性能和生命周期资格。静态墙绕行不
替代动态障碍重规划验收，以上定向结果不计入 R10 完成分子。
