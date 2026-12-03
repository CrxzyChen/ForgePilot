# R10 普通项目动画时钟入口

冻结合同：[R10-ANIMATION-PROJECT-v1.json](R10-ANIMATION-PROJECT-v1.json)。
这一步把原生时钟能力接入项目加载、TypeScript SDK 声明和 Studio 存档恢复。
仍不包含动画资源到画面的投影、事件、动态实例或完整动画验收。

## 项目用法

`native-project/5` 至 `/8` 的 `scripts/native-runtime.json` 显式选择：

```json
{"animation":{"version":"native-scene-animation/1","source":"animations/clocks.json"}}
```

源文件遵守 `schemas/native-animation-clock-source.schema.json`，定义动画目录、
片段时长/速率、语义实例 ID 与场景 `animation:clock` 组件的绑定。
组件字段见 `schemas/native-animation-clock-component.json`；该定义由编译器注入，
项目注册表不得覆盖。普通示例在 `fixtures/r10/native-animation-project`。
系统 writable 列表需包含受控实例的绑定组件；脚本通过 `readAnimation` 和
`controlAnimation` 操作，不能直接写保护组件。

加载器限制源为项目内相对 JSON 路径、最多 1MiB；检查版本、严格字段集合、
数量预算、重复身份和一一对应的场景绑定。宿主继续验证全部时钟值。
源内容参与项目修订及缓存失效；每次加载核对依赖，不能因缓存命中跳过验证。
静态时钟绑定不提供动态创建/销毁；可见性不控制播放，暂停需显式命令。

Studio 普通恢复请求携带源能力，避免恢复时丢失保护策略和源身份。
共享 Worker 使用相同加载和恢复路径。SDK 声明方法为可选，脚本应检查已选能力。
该时钟目录当前只描述播放时间，没有声称已把轨道/骨骼资源接入原生项目渲染。

## 验证结果

运行 `node scripts/check-r10-animation-project.ts`。
2026-09-28：`artifacts/r10-animation-project-v1/run-i7SZHy/result.json` 为 PASS。

- 普通磁盘 Scene、编译器及 TypeScript 模块执行全部五类控制命令，并检查
  独立实例位置、延迟可见性和直接写保护。
- 八类拒绝案例覆盖未选择能力、越界路径、不支持版本、未知源字段、重复绑定、
  非法时长、缺失对象和注册表覆盖；源变更后缓存修订改变，恢复原文件后修订一致。
- Studio direct 与 Worker 分别在 Tick 5 保存、关闭写入会话、新会话读取，继续
  20 Tick；每 Tick 的完整存档与独立不中断执行会话精确相同。
- 未选择动画的既有 `check-r10-native-project.ts` 回归通过。
- 定向 TypeScript 检查使用项目相同的 allowJs/esnext lib 等选项通过。

结果记录被测运行时代码、示例、声明、合同和实际二进制哈希。未运行物理/导航
组合保存、真实窗口画面、独立包或性能资格；ED-10/P61-03 保持进行中。
