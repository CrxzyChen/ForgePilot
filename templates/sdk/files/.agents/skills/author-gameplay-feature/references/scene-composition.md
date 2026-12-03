
## Scene instances and object Behavior

On explicit game-project/5 through /10, select `scene_composition: {version:
"native-scene-composition/1", definitions: ["source:prefab/tree"]}` after declaring
the source paths in `prefabs`. `ctx.scene.instantiate(definition, instance)` queues
an instance at callback exit. `describe`, `reference`, `resolve` read committed
membership; `unload` removes members and rejects foreign children. References are
weak, generation-bearing plain data: save them in components or ctx state, and
handle null after unload. Parent links never grant instance ownership. Direct
destroy of members is denied. Whole-World saves are supported; partitioned saves
and templates with engine-protected components are rejected by this selection.

Select `behaviors: {version: "native-object-behavior/1", bindings:
[{system: "game:actor", object: "spawn:a"}]}` for an already declared system.
Its `defineBehavior` callbacks receive `ctx.behavior.object`; absent/disabled
targets skip each callback, visible=false does not. Unbound systems retain global
semantics. Phase order, namespace, writable keys, 256 structural-operation limit
and timeout remain shared. Bindings do not grant write authority. `getState` is
per schedule entry and survives a missing target; per-instance state belongs in
World components. Module locals reset every Tick. The factory alone does not
select this capability. Check compiler/runtime and both affected ordinary hosts.

物理 Prefab 的同一模板 ID 不可经 CPU 场景接口创建：编译器与 Runtime 均拒绝，仍须使用现有物理生命周期接口。普通 CPU 实例可与已有物理 World 共存，完整物理保存恢复同时保留成员和 Behavior 绑定。
