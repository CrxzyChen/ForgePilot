# R10 原生动画独立开发包依赖

2026-09-28。合同：[R10-NATIVE-ANIMATION-DELIVERY-v1.json](R10-NATIVE-ANIMATION-DELIVERY-v1.json)。
本检查补齐 ED-10 的导出链路，不构成 P61-03 或 P63-01 完整验收。

## 修复

旧动画依赖收集器只读取网格组件中的内嵌 animation。原生加载器生成的
`render:animation` 是独立受保护组件，旧收集器会遗漏其动画源，导致独立
包缺少渲染所需数据。

`native-animation-delivery.ts` 从已准入的编译源收集静态蒙皮依赖，覆盖
入口及全部编译场景。每路径只读取一次，验证源哈希；相同路径不同预期
哈希拒绝。路径不允许越界或符号链接，每源 4MiB、总计 512MiB、4096 文件
上限。无动画项目返回空依赖，不从任意脚本字符串推断额外文件。

`prepareNativePlayerPackage` 返回依赖清单并加入 reachability；普通
`StudioGameBuildService` 使用该清单，沿用复制前后哈希核对及导出兼容性
清单。网格仍由原生资源目录复制，编译程序内保存时钟和绑定身份。

## 已执行验证

`python -X utf8 scripts/check-r10-native-animation-delivery.py`：
`artifacts/r10-native-animation-delivery-v1/run-45_xmqpx/result.json` PASS。

- 复用普通项目的两角色 × 1/4/8 材质夹具，调用正式开发包构建服务。
  每个项目另声明第二场景专属动画源；两个源均按精确哈希进入包和可达清单，
  同一源被多个部件引用时只出现一次。
- 编译完成后改源、跨定义同路径冲突哈希均拒绝。
- 拷贝实际开发包后，暂时移走测试项目目录；隔离目录只运行包内 Player，
  PATH 仅保留 Windows System32。三组均执行 20 Tick，画面数据与普通
  Studio 参考在 1e-12 数值容差内一致。
- 三张 320×240 实际 GPU 图像与已有对应 Studio 参考逐像素一致。
  包内动画源追加换行后，三组渲染均以现有修订校验错误拒绝；随后恢复原字节。
- 严格 TypeScript 检查通过。既有资源目录准入回归通过：
  `artifacts/r10-native-resource-catalog-v2/run-JHo5io/result.json`。
- 报告记录构建源码、实际二进制与隔离包文件哈希，并检查运行期间源码未变。

初次运行 `run-hkf7urje` 中第一组正常执行、渲染及拒绝均已发生，但 runner
只接受带 revision/hash 的错误文案，而现有错误是
`Published animation mesh changed; refresh runtime snapshot`，因此报告 FAIL。
修正断言以匹配该明确错误后完整重跑三组，未修改运行时拒绝行为。

## 剩余边界

此证据不代表真实交互窗口、全新干净机器、已安装 Player 或 Release 性能。
第二场景验证的是依赖收集，没有在本检查中实际切换到该场景。高级动画
子集、动态绑定生命周期与 AI 全流程仍待完成；R10 保持 1/15。
