# R10 渲染动画源身份

合同：[R10-ANIMATION-RENDER-IDENTITY-v1.json](R10-ANIMATION-RENDER-IDENTITY-v1.json)。

新增动画绑定 `schemaVersion: "1.8.0"`，在原有无导入描述文件的单片段绑定上
要求 `sourceHash` 为 64 位小写 SHA-256，`descriptorPath` 必须为 null。
仍使用稳定 skinId、sourcePath 与实例 state。该版本不允许 machine、layerStack
或 retarget 字段；旧绑定版本继续拒绝 sourceHash，未静默改变旧合同。

共享绑定解析器验证结构；Studio 项目动画加载在解析源前比较实际字节哈希，
资源预览同时核对绑定哈希与请求 expectedSourceHash。Player 在解析、采样动画
源前调用已有受限路径/字节/哈希校验。正确哈希进入现有采样与 GPU 蒙皮路径，
不维护另一套动画算法。

这解决编译后动画源被同路径替换却仍被新画面消费的问题。不是完整驻留或性能
资格证明；后续已补入[单帧资源校验复用](ROUND-10-ANIMATION-HASH-REUSE.md)，
其作用范围及剩余成本单独记录，不能将图像相等当作整帧性能通过。

## 验证

```powershell
python -X utf8 scripts/check-r10-animation-render-identity.py
```

2026-09-28：`artifacts/r10-animation-render-identity-v1/run-80mfrb8y/result.json`
为 PASS。runner 复制中立夹具后运行，不修改历史夹具。

- Studio 绑定解析与源修订检查通过；定向 TypeScript 检查通过。
- Player 对 1/4/8 材质、Tick 0/30 共六组输出新旧绑定各一张图，12 张图逐组
  RGBA 精确一致。已目视检查 8 材质 Tick 30 输出，两角色均可见。
- 每组拒绝缺失哈希、错误哈希、非法哈希、旧版本附加哈希；同路径源仅追加
  换行（仍为有效 JSON）也被拒绝，随后恢复测试副本原始字节。
- GPU 测试实际执行通过；普通动画回归 13 通过、84 忽略。
  新增外部 GPU 测试在普通回归中仍被标记忽略，但在本 runner 中单独执行。
- 报告记录源、输入、二进制及图片哈希，检查运行期间源码与夹具未变化。

普通原生项目尚未生成此绑定，也未接入两端增量投影；没有声称 Studio 实时
窗口、完整高级动画矩阵或独立包通过。P61-03 和 R10 整体验收状态不变。
