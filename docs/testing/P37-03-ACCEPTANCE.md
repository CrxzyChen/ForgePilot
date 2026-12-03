# P37-03 — 场景/Prefab引用、共享更新与独立变体验收

状态：通过。仅关闭P37-03，不代表P37、R6、外部格式支持或独立Copilot制作完成。

## 被测源码与整批回归

- 完整回归：会话50288 exit 0，`artifacts/r6-shared-final-full-check.log`；打包MCP先通过`artifacts/r6-shared-final-bundled.log`。
- 被测工作树内容SHA256：`5449c94c019d5a46acbe0914e055849079a0fce1d455bb9b8033b7190c1d2cad`，1539文件。原分支未提交、重置或清理。
- 回归结束后保存逐文件相同的隔离快照：`artifacts/r5-release-source-7xahHd/SOURCE-SNAPSHOT.json`，提交`570ff893f01ecd3464b3e42dd0da47d1f335114c`，内容哈希相同。
- 测试在原工作目录执行；隔离checkout用于保存相同源码，不冒称已在隔离目录重新构建。验收文档和看板更新发生在该快照之后。
- 全量输出包SHA256：`647cc6be0b6e58b2eb164f15a162b213d4c905f09b8ee47afe769a20eb47bccb`，已直接重算；干净解压安装、便携卸载和用户数据保留通过。此包不是R6最终公开发布。

## 要求与证据

| 要求               | 实际验证                                                                                                                                        |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| 稳定引用与影响范围 | `model.resource.references`扫描配置场景目录和Prefab，返回文件/对象/组件语义ID和修订；不匹配脚本字符串；坏文件、链接、歧义和限额不能变成“零引用” |
| 人类绑定流程       | 真实Electron在非启动场景选择既有mesh组件，预览、应用、撤销；只变更目标mesh字段；影响数量随绑定变化，不完整扫描阻止发布预览且可恢复              |
| Prefab复用         | 由已绑定对象创建Prefab并实例化，保存稳定资源ID；资源重建时两个直接实例及一个Prefab实例同步更新，无需重写场景或Prefab                            |
| 独立副本           | `model.duplicate`生成不同模型ID，发布为不同资源ID；配方及发布来源持久记录直接父模型、项目相对路径和源SHA256；祖先文件移走后仍可读取、发布       |
| 双向独立性         | 真实Player依次显示蓝蓝蓝蓝→红红蓝红→红红绿红；共享更新不改副本，单独修改副本不改其他实例，色带位置/像素计数与产物字节均验证                     |
| 保留行为与碰撞     | 场景和Prefab字节在资源更新前后不变，保留手工collider与core:script，脚本仍在游戏包可达列表；测试挂载空行为，不冒充完整玩法测试                   |
| 事务与撤销         | 源/清单/产物/场景/引用修订冲突拒绝；复制、发布、绑定走ChangeSet，精确撤销；原生before与rollback PNG哈希相同                                     |
| 真实MCP            | 源码与打包MCP子进程执行预览、提案、查询、复制、发布和绑定；未审批不能应用，正常审批后方可应用；宿主精确撤销。不是模型返回假工具结果             |

## 真实界面和原生帧

- 完整P36：会话83151 exit 0，`artifacts/r6-shared-pixel-p36.log`，目录`artifacts/p36-model-document-ui-aPojxy`。包含两共享实例改色、独立副本像素保持，以及既有建模/导入/拖拽/撤销回归。
- 独立视口探针：`artifacts/p36-model-document-ui-FXA6zg/resource-viewport-shared-before.png`与`resource-viewport-shared-after.png`已查看；颜色序列红蓝/红蓝/红蓝→红绿/红绿/红蓝。
- 原生综合门禁：`npm run check:p37:shared-native`，会话87865 exit 0，`artifacts/r6-shared-native-behavior.log`；目录`artifacts/r6-shared-native-rpaNPz`，每一步实际构建Development包、验证两项mesh资源、运行wgpu窗口三帧。
- 原生before/rollback SHA256：`c79bf80d5d7a4acf3b6a1c574cf16381549da7df130ede2f85a9968a6eaef09a`；副本单改帧：`10562c08446e9ebd495e71a130e47ed807f23f08d24bafed89d03b31344e817a`。报告同时记录场景、Prefab、独立产物和对应源码内容哈希。
- 主题合同、P15质量、类型、lint、文档门禁通过，见`artifacts/r6-shared-pixel-{contract,p15,type,lint,doc-final}.log`。保持既有Midnight Workshop样式。
- 各批增量、失败与修正过程见[P37-03进展记录](P37-03-SHARED-RESOURCE-PROGRESS.md)。原生/MCP最新变更仅补测试与文档；整批回归未修改产品实现。

## 边界和未完成内容

Prefab引用通过绑定场景对象→创建/实例化Prefab及既有实例应用流程使用；不声称`model.resource.bind`可以把任意Prefab文件当Scene直接编辑。来源记录不等于许可或真实性认证；图片资源仍可共享。

P37-04任意静态网格的完整编辑器/Runtime/Player一致显示及P37-05错误恢复尚未验收，包括已发现的对象覆盖贴图错误事件/重试缓存问题。P37-06–10外部三格式导入、资源化、覆盖和重导入仍单独交付。真实Copilot编排、游戏闭环、A–F独立观察和最终负责人验收属于P38–P40，开发夹具不能替代。
