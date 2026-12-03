# R7 独立 Windows 验收交接

状态：USER_REPORTED / OWNER_ACCEPTED。负责人已明确表示在其他主机检查并确认验收。下方为原交接步骤，不推断每一步均已执行；没有新的自动化回执。详见 `ROUND-07-OWNER-ACCEPTANCE.md`。

需要独立 Windows x64 机器或具备可用图形加速的 Windows VM，不挂载开发仓库、
node_modules、原 Studio 用户数据或 Codex 凭据。无需为本次道具验证充值或生成
新素材。无签名提示须如实记录，不关闭系统安全检查或绕过拦截。

## 三份私人测试包

1. Studio：`artifacts/studio-windows/AI-Game-Studio-0.4.0-preview.1-r7-delivery-20260911b-win-x64.zip`
   SHA-256 `e4be56b25192836615c50a8a1e55a8867d3cd2e7141f41f36d04755f088590e8`。
2. 可编辑项目：`artifacts/r7-editable-delivery-bY40Ry/R7-Signal-Lantern-editable.zip`
   SHA-256 `c6d9cee296d1159c8f3aebfab084b34280f0133689b442c9b6c7398f17d2eee8`。
3. 独立游戏：`work/r7-toolchain/signal-lantern/out/windows-release/build-8WbJnI/R7-Signal-Lantern-0.1.0-release-win-x64.zip`
   SHA-256 `58219bf1774e01aa05662b5a4a6d0a6ddbc435877c47f2f34d9d2f2bdb93841e`。

使用 PowerShell `Get-FileHash -LiteralPath '<实际 ZIP 路径>' -Algorithm SHA256`
核对，分别解压至新的空目录。资产仍为私人测试，不能因此公开再分发。

## 实际步骤与结果记录

- 记录 OS 版本、GPU/驱动、屏幕缩放、时间、是否虚拟机；不要采集密钥或账号信息。
- 启动 Studio 的 `AI Game Studio.exe`，不要求预装全局 Node/Codex。
- 打开解压项目根目录，打开 `scenes/main.game.json`，确认带贴图信号灯可见。
- 打开 `models/signal-lantern.model.json`，确认五部件、1732 三角形与轮廓。
- 选择外壳部件进入 UV，确认展开图；打开外壳 material.json，等待完整预览球。
- 在副本修改材质名称并保存、关闭/重开读回，再恢复名称保存。记录失败提示，
  不手工改回文件来伪造 UI 成功。
- 关闭并重新启动 Studio，再打开项目；重新发布模型并确认资源 ready。
  导出的 GLB 应为 `085ee30060329f53e0f2baf6410a047c26bf5531d35c2be8dff59cd0c444c3cd`。
- 通过项目构建与发布执行 Windows 包构建并打开。记录构建报告，不因 ZIP 时间
  戳变化要求全包字节一致；核对核心内容与 GLB 哈希。
- 另行启动第三份解压包的 `R7 Signal Lantern.exe`。对照场景/模型/Player 的
  原始同机截图和已记录相机设置，检查贴图、明暗及轮廓，不能拿不同相机的像素
  差直接判定材质不一致。
- 分别记录 PASS / FAIL / NOT_RUN，提供原始截图及错误日志。不要提交凭据。

本机已有同机清理 PATH 与独立数据目录证据，但并非此处的独立环境。
只读检查未发现可直接使用的 Windows Sandbox / Hyper-V 管理命令，Docker
服务停止；未安装虚拟机、启用系统功能、重启或向外部主机传输私人资产。

剩余用户确认：是否接受 R7 工具链范围及已知限制，人物验收已取消，不等于通过。
