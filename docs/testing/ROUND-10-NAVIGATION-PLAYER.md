# 导航独立 Player 与窗口验证

2026-09-28。ED-09 开发证据，P61-02 未验收。
冻结合同：[独立执行](R10-NAVIGATION-PLAYER-v1.json)、
[真实窗口呈现](R10-NAVIGATION-WINDOW-v1.json)。

## 独立执行

`node scripts/check-r10-navigation-project.ts --obstacles --player` 通过：
`artifacts/r10-navigation-player-v1/run-VSB37U/result.json`。

普通模板创建 `/7` 3D 和 `/8` mixed 项目，实际 TS 脚本通过共享 SDK
声明编译。每种项目用三个原生宿主执行 1/8/8 Tick 批次，再用三个
独立开发 Player 进程推进到 Tick 501，最终物理组件精确一致。
宿主与 Player 中的游戏断言覆盖动态盒形障碍更新、重规划目的地版本、
无变化更新、到达、取消、移除墙和导航障碍、换目标后的再次到达。

Player 在仅有可执行文件、编译包和请求的目录中启动，PATH 仅包含
Windows System32。导航源及障碍系统写权限完整进入编译包。执行不
读取原项目 TS/导航文件；记录进程 PID、包、二进制与观察文件哈希。
这不是清洁虚拟机或正式发布包验收，也不以本机移除开发工具作证明。

物理观察返回 `native-player-observation/2`，checkpoint 为 null，
状态明确为 `SDK_PHYSICS_SAVE_UNAVAILABLE`；观察通过不等于物理存档可用。

## 开发构建与真实画面

`scripts/check-r10-navigation-window.ts` 接受上述通过报告；先核对其来源
哈希及原项目修订，再复制项目加入呈现组件。角色以青色盒形标记表示，
实际求解器仍为胶囊；灰色地面、橙色墙体及固定透视相机只提供观察，
原导航/物理行为和脚本不变。mixed 案例验证 `/8` 的 3D 导航呈现，
不据此宣称完整 2D 叠加画面已验收。

两个项目均通过 `StudioGameBuildService.build('development')` 生成包，
复制到独立目录后运行。Tick 1、80、202、501 的原生宿主与 Player
渲染 payload 精确一致，并分别启动实际 wgpu-surface 窗口捕获 GPU 帧。
墙存在时三个可绘制对象，移除后两个；青色角色始终可见，橙色墙像素
仅在移除前存在，角色初末位置明显变化。捕获实际尺寸为 1920×1080。

最终窗口记录：`artifacts/r10-navigation-window-v1/run-NvGiWI/result.json`。
逐帧宿主快照、Player 观察、窗口输出及图片与哈希保存在对应包目录。
视觉检查另记 `visual-review.json`，不把执行器默认的 PENDING 当作完成。
定向 TypeScript 检查通过。

## 范围限制

本次增加可执行验证，没有修改导航运行算法或降低既有门槛。
真实 Player 表面呈现已经验证；原生宿主投影比较不等于实际 Electron
Studio 渲染检查。固定 Tick smoke 不证明 OS 输入、焦点、暂停交互或
输入延迟。AI 制作旅程、完整物理磁盘存档、代表负载性能、生命周期
及最终独立发布资格仍待完成。qualification 保持 NOT_RUN，R10 为 1/15。
