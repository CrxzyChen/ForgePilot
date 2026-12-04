# 大型桌面纹理目录


普通桌面预览与 Player 构建按实际写出的唯一纹理 blob 字节数选择合同。累计不超过 768 MiB 时继续生成 `native-texture-delivery/2`，超过后使用 `native-texture-delivery/3`，上限为 2 GiB。旧版 /1、/2 的准入预算和断言继续适用。包中的选择版本必须与索引匹配。SHA-256、原始 RGBA、完整 mip 链、每个模型的解码分配上限和 GPU 驻留预算沿用各自的合同。

验收负载含 813 个模型、724 个唯一纹理 blob，交付字节数为 1,947,066,084。Studio 准备进程对这份负载报告暂存 788,716,379 字节。接收端复核项目已声明的资源目录预算与附加文件字节数，缺省暂存和附加文件仍各受原 512 MiB 限制。边界回归见 `texture_delivery::shared_tests` 和 `studio/workspace/player-staging-budget.test.ts`。

大型目录的桌面构建报告使用 `build-file-inventory/2`。包含 SHA-256 文件清单的完整回执最多 1 MiB，其余字段仍受原 256 KiB 限制。Windows 按流创建 ZIP 和计算大文件摘要。ZIP 压缩级别只影响封装，解包后的文件继续按完整清单校验。发行资格、独立的验包命令和其他桌面平台的打包上限按各自入口验证。
