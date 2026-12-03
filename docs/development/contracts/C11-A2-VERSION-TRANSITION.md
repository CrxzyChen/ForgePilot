# C11-A2 · 已应用素材版本迁移

2026-11-06，实施前冻结。唯一计划 C11-A2，既有 release/4 音频、/5 单 skin 动画、/6 复合效果与 lock/5 不变。本合同不扩大共享动画到多 skin，也不把脚步 CPU 检查计作本项验收。

## 状态与事务

库拥有不可变素材版本；项目锁拥有选中资源副本，项目拥有场景、动画目录和效果实例模块。运行会话、输入、VM、solver、recipe 状态、音频设备和存档均不迁移。源 revision 改变后的旧存档保留原拒绝语义。初次引入沿原安装算法；已使用版本迁移与资源、目录、锁变更合成同一可审核的原 ChangeSet，不先安装再补引用。

原安装器的资源准备/发布/计账只有一套。类型化实例迁移在资源候选准备后执行，原引用扫描改为读取最终候选内容；所有原始读取仍加入事务 before 守卫。选中场景或脚本不能加入 owned 免检集合；未选引用仍然阻止删除旧身份/hash。首次安装和无迁移选择的旧入口保持原行为。

输入在原 `SharedAssetInstallInput` 增加可选 `versionChange`，形状为 `{version:'shared-asset-version-change/1',instances:[...]}`。只允许已有相同类型的 animation/effect 安装，1–64 个显式实例且不重复；完整操作仍遵守 64KiB 输入上限。每项具有当前 runtime.scene 的 `scenePath/expectedSceneHash` 和 `expectedSourceHash`。

- animation：`kind,instanceId,clockKey:{object,component},skinKeys:[{object,component}],expectedClockCatalogHash,expectedSkinCatalogHash`。每项 1–64 个 skinKey，总数仍受现有编译器 4096 限制；不能假定 clock 与 mesh 同对象。
- effect：`kind,systemId,instanceId,expectedModuleHash,expectedBindingHash,expectedFrameworkHash,slots,busId`。slots、语义身份与源字段使用原有限效果准入。

目录路径从 runtime 选择得到，模块路径从 instanceId 的既有确定性规则得到；外部不能指定任意写入路径、recipe 或可执行文件。所有 hash 必须对应当前原文件。资源仍保持 256文件/256MiB、动画源4MiB、效果源256KiB、引用扫描64MiB及原模型/场景/PCM/脚本预算，不新增全局缓存或运行分支。

## 类型化迁移

效果首次应用和迁移共用同一完整确定性模块生成器，删除首次应用中的内联旧生成逻辑；提取前后字节必须相同。依据旧已验源、绑定与宿主 recipe 重建旧模块并逐字核对，手写/修改过的模块、错误框架/绑定或槽拓扑变化拒绝，不进行正则 hash 替换。所需对象、组件、writable 和 voice 行身份必须对应原实例。对源导致变化的组件字段做三方合并：当前等于旧值才替换，等于目标值不重复写，其余冲突拒绝；源未改变的字段及无关组件保持，包括作者调整的变换。此保持不改变 recipe 在触发时覆写位置等字段的原语义。

动画保留 clock/instance/clip/skin/骨骼局部身份和业务参数。显式核对独立 clock 与 mesh 键、原 sourcePath/sourceHash、clock/skin catalogs 和实例引用，类型化更新目标目录、绑定及必要 mesh 引用。不可移除仍使用身份或让原时间参数无效；不猜测角色重定向或缩放播放时间。共享 catalog 的未选实例、不同 sourceHash 的关联 skin 必须被最终准入/引用守卫覆盖。

迁移准备返回原 before/after/label/message/data 计划，并在审核中展示 from/to、受影响实例和存档兼容边界；项目 owner、fingerprint、原始文件 hash、取消/失效 token 和原子失败回退沿原流程。普通 animation/audio/render/module 校验作用于完整候选；实际确认前/验收还须走完整普通项目编译，scene-only overlay 不充当多文件编译证据。

精确事务 rollback 恢复 before，遇到后续编辑依旧拒绝。另行选择旧 release 也经过相同迁移；它只保证该目标版本，不保证恢复任意历史项目字节。两者都不回滚活动 solver 或外部 I/O。

## 冻结基线与验收

改前真实执行：`artifacts/c11-version-transition-20261106/baseline-effect-install-01` 8项、`baseline-animation-install-01` 10项、`baseline-effect-apply-01` 12项通过，各保留原断言；其中已使用旧 sourceHash 引用拒绝、重复应用与本地修改拒绝是需要保持的失败行为，不是引擎缺陷。这些检查不冒充完整 r2 安装或普通运行。

先验证旧生成字节、变更/本地修改三方合并、身份/版本/预算与无部分修改，再沿原安装→审核→ChangeSet 完成真实已用实例 r1→r2→r1。独立音频内容替换复用原资源入口。两个真实不同项目身份按需选择，检查未选依赖不落盘；Research/Beach 的现有原模型不能因演示需要绕过单 skin 合同，须显式安装合法共享源。覆盖取消、修改后确认拒绝、缺失/篡改、原子失败以及回退。最后移开库与暂存，仅项目文件重新普通编译，验证两项目普通 Studio/Player 的实际动画/效果、输入、保存/拒绝边界及退出回收。

C11-A2 仅在上述完整矩阵有来源绑定证据时验收。听感、性能、设备、离地恢复和 C04/C10 欠账分别保留；局部纯函数通过或只写合同不算本项完成。不安装、发布、重启用户客户端或生成付费素材。

## 共享审核与提交的实际写入集合

2026-11-06，修复前冻结。`frontier-transition-04` 的实际确认失败保留：完整候选已通过，但确认将只读来源守卫也作为写入，重新校验未被普通编译选择的492对象prefab而报 `NATIVE_PREFAB_INVALID`。共享引入的审核与确认必须调用同一字节差异计算：按utf8/base64解码比较，只提交真正新增、修改或删除的文件。完整 `expectedHashes`、已批准的 `prepared.fingerprint`、后端身份、项目生命周期和一次性token校验保留；事务写锁内的完整workspaceFingerprint仍覆盖所有未排除作者与二进制文件。只读守卫若落在指纹排除目录（`.git`、`.aigame`、`node_modules`、`dist`、`out`）须明确拒绝，不能悄然免校验。不改变prefab/schema/预算、完整候选编译或事务实现；实际改动的无效文件仍拒绝且无部分写入。定向检查使用受控worker计划、真实controller和原文件事务，覆盖审核/写集合、全来源改写拒绝、取消、失败与仅实际写文件的撤销。

Windows路径别名边界：只读守卫的目录段按小写与既有排除名集合比较，保守拒绝 `.AIGAME` 等大小写别名指向真实排除目录的情况。此检查不改变workspaceFingerprint的实际目录枚举协议。须用真实小写目录和大写别名验证文件内容可达、修改不改变指纹且准备仍明确拒绝。
