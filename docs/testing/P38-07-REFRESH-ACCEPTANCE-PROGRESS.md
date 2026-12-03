# P38-07 — 刷新触发验收进度

2026-09-08：P38-07 未验收，R6 保持 26/40。

原有证据包括 59,999/60,000ms 阈值、手动刷新、错误和时钟回退规则；管理器同账号缓存失败保留、单飞、旧账号响应隔离；真实 Electron 错误提示、目录时间/缓存说明、弹层焦点/边界，以及账号切换后的 busy/error 隔离。96461 全量通过对应此前测试版本。

本次补充 scripts/check-p38-copilot-model-controls.ts 的实际刷新参数断言：首次聚焦 manual、再次聚焦 if-stale、窗口前台 if-stale、请求未结束时多触发单飞，以及未登录时前台不触发。只修改测试，没有改变 UI 样式或产品实现。

首次新门禁 exit 1：`artifacts/r6-p38-refresh-trigger-gate.log`。Electron GPU 子进程退出 -1073741515，随后测试页面 ERR_FAILED，在交互断言前失败。不能将它算成新增用例通过，也不能据此断言刷新逻辑错误。保留 `artifacts/p38-model-controls-62UL7G` 现场。宿主审批服务另有额度限制；没有以其他启动方式绕过已拒绝的跨模型实测。

下一步：取得可用的真实 Electron 测试环境，执行上述新增断言和对应回归，再按完整合同验收。此前 96461 结果不覆盖本次新增断言。

## 后续定位与通过

宿主隔离运行获准后 GPU 启动错误未再出现，但首次聚焦断言前的 refreshModes 未初始化。增加 executeJavaScript 失败语句诊断，定位为隐藏窗口缺少文档焦点，未触发 focus 事件，不是目录请求返回错误。为隐藏夹具启用与 Studio 现有测试一致的 Emulation.setFocusEmulationEnabled；不显示窗口或抢占 OS 焦点，不改变产品实现。

`artifacts/r6-p38-refresh-trigger-focused.log` exit 0：首次 manual、后续 if-stale、前台触发、未登录不调用、跨触发单飞，以及原有账号隔离和 100%/150% 几何断言均通过。此前 host/diagnostic 失败日志保留，不改写成通过。新增测试后的全量回归仍待完成，产品计数保持 26/40。此前被拒绝的外部跨模型请求未重试。
