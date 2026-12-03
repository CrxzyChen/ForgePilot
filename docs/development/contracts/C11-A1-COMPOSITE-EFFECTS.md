# C11-A1 复合效果源、依赖与实例

2026-11-06，实施前冻结。沿唯一 Game SDK 2、Project10/rendering1/audio2 和既有粒子 /4–/6、点光及可靠音频执行；不新增运行时、调度线程或游戏名称分支。C11-A1 仍 PARTIAL，以下不是已验收声明。

## 权威和交付

- `effect-source/1` 是可编辑纯数据源；只含效果身份、60Hz Tick 参数、粒子层、一次性音频 cue、点光 cue 和预览相位。不得包含场景对象/组件、voice/bus/listener、脚本正文、运行中 sequence/startTick 或库地址。
- DTO 固定在 `studio/contracts/effect-source.ts`：`effectId/name/ticksPerSecond/durationTicks/layers/audio/lights/preview`。粒子层为 `id/delayTicks/meshResourceId/offset/rotation/scale/orientToNormal/burst/medium?`，vec3 为 `{x,y,z}`；音频为 `id/delayTicks/clipResourceId/volume/referenceDistance/maximumDistance`；点光为 `id/delayTicks/durationTicks/offset/light/intensityCurve`，light 使用原 `color/intensity/radius`。局部 cue ID 全源唯一。
- 唯一延迟位于 layer/cue.delayTicks。burst 模板必须 startTick=-1、seed=0、delayTicks=0、worldSpace=false、origin=0、detachOnTrigger=true；实际触发由 recipe 写入独立位置、seed 和权威 Tick。原 burst、medium、点光及音频空间参数校验不得简化。
- 源最多 256KiB、16 粒子层、16 音频 cue、4 点光 cue；保留原每 emitter 预算，源 reserved particles 总和最多256。每 cue 延迟0–600Tick，总时长1–4200Tick。源纯校验保证所有视觉结束不晚于 durationTicks；依赖闭包读取 WAV 元数据后验证音频结束也不晚于该时长。允许显式静默尾段；不截短实际45秒扬尘或提高现有场景容量。预览相位1–4个、严格升序，范围0..durationTicks。
- 根依赖只允许明确的 mesh/audio 语义 ID；模型沿现有 model-recipe→材质→图像闭包。没有额外材质覆盖或直接粒子贴图通道，原普通粒子规则不变。去重后同ID跨类型必须拒绝。
- 库 `kind:effect` 必须 release/6，唯一 `shared-effect-package/1` 描述 `{version,sourcePath,sourceHash}`；源路径 `effects/**/*.effect.json`，原 files/bytes/hash 和不可变发布规则不变。历史版本不新增语义。完整闭包在捕获、发布/读取和安装重验，拒绝未声明文件/依赖、损坏或超预算。
- 项目 lock/5 拥有 `effects/library/<slot>/*.effect.json` 和选中依赖的独立副本。只类型化重写 effectId、meshResourceId、clipResourceId；局部ID、时序、参数不变。复用普通模型发布与 WAV/PCM 预算，不隐式迁移清单或选择音频。仅引入资源不创建场景、voice、脚本或输入。

## 显式应用和执行

- 项目应用是单独可审查的既有文件 ChangeSet：选择场景、明确的有限粒子槽、voice/emitter/bus/listener 和独立点光槽、模块与精确权限。不能抢占原对象或藏在库 CRUD 中。Project10/rendering1/audio2 为当前纵切；版本不匹配明确要求迁移，不自动提升。场景总容量必须走普通编译准入。
- 应用读取源 hash，生成该次参数快照和显式语义绑定的项目模块；项目脚本是执行权威，库或源修改不会暗中改变活动实例。再次应用必须展示差异并匹配原源/绑定 hash。运行态只对已应用快照负责，不声称 guest 自行 SHA 验证外部文件。
- SDK opt-in recipe 提供 `prepareEffect/effectState/triggerEffect/advanceEffect/cancelEffect/clearEffect`。prepared 拥有独立只读定义和显式绑定；state 为版本化 JSON，绑定 sourceHash、bindingHash，保存事件序号、Tick、有限 pending 和槽使用状态，不持世界/renderer句柄。普通 getState/setState 保存恢复，变化或倒退Tick未恢复对应状态时拒绝。
- 每个绑定槽携带 cueId，指向相应粒子层/声音/点光；只在同 cue 的预置槽里选择，禁止从全局类型池把火焰放到烟雾 mesh/burst 上。cue 与 slot 都使用稳定语义ID，所有对象/组件显式指定。源 cue ID 最多160字符且跨三数组唯一；offset/scale上限1e6（scale为正正规数）、rotation绝对值最多360000；点光曲线各值0..1，尾值0。这里只限制源能力，不扩大原组件预算。
- 每个 program 最多16个粒子绑定槽、16个 voice 槽、4个点光槽，pending 最多64个触发事件；同Tick槽独占，按到期Tick/事件序号/cue序稳定执行。容量耗尽明确计 omitted，不改变伤害或任务。超时或延迟触发不使用显示帧/墙钟；暂停依权威Tick不推进。
- 全部事件/绑定/状态、将执行的命令及有限值在写入前验证。SDK写入/音频错误向上抛出，不能吞掉或把组件回滚称为外部音频回滚；失败会话处理沿原机制。缺少音频支持不能静默吞 cue。cancel只取消指定事件未发 cue；clear停止绑定输出并清 pending，不能伪称已发送音频尚未被消费。
- 旧 surface-feedback 的 ray/damage/destruction 工具与原断言保留；迁移后的游戏删除对应本地 delay/pending/bindings 猜测调度，使用同一新版本 recipe。不要复制战斗、地形或攻击决策进效果服务。

## 验证和后续

完整目标包括：抢滩重爆炸四层+WAV、金属命中跨项目研究站交互、基于已提交位移/接地的脚步组合；独立库选择/时间线参数/真实时序预览、资源导入与独立应用、离库构建、普通 Player/Studio 音画/输入/暂停/存读档或重开/寿命及回收。脚步音源当前缺失，应保留待采用，不能用枪声或静音替代。

预览复用原有有界 worker（2槽、60秒、16MiB），以实际 Tick 推进产生 detached burst 的 renderSnapshot，再原生渲染；Tick0静态拼图不是时序验收。所有原预算与取消/迟到隔离保留，实际超时不改阈值或无限重试。可靠音频顺序、图片和实际听音分别举证。

本合同后的逐段实现/检查不自动授予普通入口、性能、听音或完整C11-A2升级回退资格。原 C04 保存/完整恢复、C10失败、稳定60Hz及设备欠账全部保留。
