# 物理存档定义一致性

## Player与Release复核

冻结 [Player定义拒绝合同](R10-PHYSICS-DEFINITION-PLAYER-v1.json)。
`python -X utf8 scripts/check-r10-physics-prefab-player-save.py artifacts/r10-physics-studio-save-v1/run-KjOzel --definition`
完整六组通过：`artifacts/r10-physics-definition-player-v1/run-yz23jl95/result.json`。
2D/3D在Tick 1/2/3保存、独立writer/reader继续九Tick，完整求解器字节与
Studio direct/Worker相等。reader通过Player的保存入口写入修改宽度且摘要
正确的存档，加载返回SDK_PHYSICS_CHECKPOINT_INVALID；完整求解器、显示数据、
会话身份及原存档不变。六组结果、产物哈希和源哈希另行复核通过。
同修订Studio回归为 `artifacts/r10-physics-studio-save-v1/run-KjOzel/result.json`；
Player一般存档回归 `artifacts/r10-physics-player-save-v1/run-sdyrlrz2/result.json`
25项通过、1项既有导出包actor忽略，忽略项不计通过。

测试依赖增加Base64开发依赖并更新锁文件，没有增加生产接口。首次编译缺少
该开发依赖的失败保留在run-b9wlxnxk。初次Player报告run-158rqc_5误报PASS：
旧脚本按过时的payload单独摘要检查新存档；无消息AssertionError转成空字符串
后又被当作无错误。现按现行格式/游戏ID/数据版本/payload联合摘要验证，
异常保存堆栈并使用明确的None判断，加上完整六组数量断言。修复中间的
run-w7yr2wyt明确FAIL。run-158rqc_5的整组证明撤回，不能作为通过证据。
同一执行器的历史物理Prefab run-dgnidu8b、run-mgj26_mm及导航run-031og8bi
也存在零案例误报；前两者由本次六组替代，导航后续有效复测见
[导航存档当前证据](ROUND-10-NAVIGATION-SAVE.md)。

当前Release原生宿主重建后，原v1六次拒绝检查通过：
`artifacts/r10-physics-definition-restore-v1/run-uceARg/result.json`。
本节Player为嵌入代码的独立测试进程，不是实际窗口或已安装发布包；
Release结果为正确性复核，不是时延或完整P60-03资格。R10仍1/15。

## 开发版修复与验证

2026-09-28：恢复候选提交前，核对初始物理对象的碰撞体/刚体组件与源定义
一致；运行时生成或同ID重生对象必须同时匹配一个合法物理Prefab的求解器
定义、变换组件ID、对象映射、物理组件集合和值及固定缩放。删除后的物理
定义不能无对应刚体残留。该检查不冻结位置、旋转、普通自定义组件或全部
引擎拥有状态；没有新增存档字段或修改合法SDK操作。

检查仅在冷恢复时执行：借用并索引源/候选组件，按变换组件ID与求解器定义
指纹分组Prefab候选，同组比较定义及语义后缀，不逐Tick工作，也不为每个
恢复对象重扫全部Prefab或复制组件值。候选匹配仍受已准入目录规模限制。

冻结扩展矩阵：[R10-PHYSICS-DEFINITION-RESTORE-v2.json](R10-PHYSICS-DEFINITION-RESTORE-v2.json)。
`node scripts/check-r10-physics-definition-authority.ts`：
`artifacts/r10-physics-definition-restore-v2/run-1fzoob/result.json` PASS。
2D/3D × 初始/新生/同ID重生 × 宽度/质量/缩放 × 三次，共54次拒绝均返回
SDK_PHYSICS_CHECKPOINT_INVALID，活会话观察（含身份与Tick）不变；各组合
先成功恢复未经修改的存档。使用当前debug原生宿主，执行前后哈希一致。
首次扩展测试推进初始邮箱夹具到未投递IO回执的Tick，产生missing result；
已修正为该夹具有效的一Tick边界，新生/重生仍推进三Tick，未降低拒绝预期。

最终Rust物理过滤回归70项通过，日志位于该目录 `rust-regression.log`。
`node scripts/check-r10-physics-studio-save.ts`：
`artifacts/r10-physics-studio-save-v1/run-t6CxQA/result.json` PASS，覆盖普通
物理保存/加载和direct/Worker物理Prefab删除重生、继续执行。测试脚本严格
TypeScript检查通过。独立Player及Release尚未对本次修改重新构建/验收；
此前Release生命周期报告保留其原修订，不能改称本次物理恢复改动的证据。
P60-03及R10完成数不变。下文保留修复前的失败基线。

## 修复前基线

2026-09-28，P60-03，修复前状态 FAIL。
冻结预期：[R10-PHYSICS-DEFINITION-RESTORE-v1.json](R10-PHYSICS-DEFINITION-RESTORE-v1.json)。

使用既有普通2D/3D物理项目的隔离副本、当前Release原生宿主和
`NativeProjectSession.savePersistent/loadPersistent`，每种维度运行三次。
先推进一个Tick，保存并成功恢复原档；随后只将外部存档组件元数据中的
碰撞体size.x从1改为2，按公开格式重新计算完整性摘要，求解器字节保持原样。
该探针不绕过解析器，也不修改源项目或活动用户会话。

`node scripts/check-r10-physics-definition-restore.ts` 退出码1：
`artifacts/r10-physics-definition-restore-v1/run-Jxv2lU/result.json`。
六次全部错误接受恢复，错误码为空，观察到的碰撞体宽度均由1变2；
求解器数据仍为原宽度。源文件哈希核对通过，测试脚本严格TypeScript通过。
未将预期改成接受以使测试通过。

定位：物理driver的restore_full会核对求解器定义与源定义；
validate_restored_components核对Tick和变换姿态。restore_candidate按Schema
重建保存的组件并恢复写权限，但未核对不可变物理定义组件与源/求解器的
一致性。完整性摘要只能检验字节是否损坏，不能证明这些语义一致。

修复要求是在候选提交前验证定义来源，覆盖初始对象、合法删除、同ID重生和
动态物理Prefab映射；不能将全部只读或引擎拥有的组件冻结为启动值，因为
变换及其他引擎状态会合法变化。必须保留普通存档恢复、失败不替换活会话、
动态Prefab和两维继续执行回归。当前基线只证明初始碰撞体定义的缺口，
不代表上述完整修复矩阵已实现；后续开发版证据见本页首节。
