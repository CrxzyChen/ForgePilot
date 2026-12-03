import plan from '../docs/development/ENGINE-PLAN.json' with { type: 'json' };

type SourceTask = (typeof plan.milestones)[number]['tasks'][number];
export type EngineTask = Omit<
  SourceTask,
  'acceptance' | 'evidence' | 'dependsOn' | 'implementation'
> & {
  dependsOn: string[];
  entryPointScope?: string;
  evidence: string[];
  acceptance: {
    id: string;
    criterion: string;
    status: string;
    evidence: string[];
  }[];
  implementation?: string | { completed: string[]; remaining: string[] };
};
type Milestone = Omit<(typeof plan.milestones)[number], 'tasks'> & {
  tasks: EngineTask[];
};
export const enginePlan: Omit<typeof plan, 'milestones'> & {
  milestones: Milestone[];
} = plan;
// The rebuild is the current work; retained acceptance stays visible after it.
export const milestones = [
  ...enginePlan.milestones.filter(
    (milestone) => milestone.id === enginePlan.reconstruction.newMilestone,
  ),
  ...enginePlan.milestones.filter(
    (milestone) => milestone.id !== enginePlan.reconstruction.newMilestone,
  ),
];
export const taskStatusLabel = (status: string) =>
  ({
    NOT_STARTED: '未开始',
    IMPLEMENTING: '开发中',
    VERIFYING: '验证中',
    BLOCKED: '阻塞',
    DONE: '已验收',
  })[status] ?? status;
export const tasks = milestones.flatMap((milestone) => milestone.tasks);
export const completedTasks = tasks.filter(
  (task) => task.status === 'DONE',
).length;
// Owner-directed architecture work takes precedence over explicitly deferred device work.
export const nextTask =
  tasks.find(
    (task) =>
      task.id === plan.architectureRevision.currentTask &&
      task.status !== 'DONE',
  ) ?? tasks.find((task) => task.status !== 'DONE');
export const engineDocuments = [
  { title: 'N18-01 大地图跨区动态角色', path: 'docs/development/contracts/N18-01-CROSS-REGION-ACTORS.md' },
  { title: 'N18-02 活动区留守角色的卸载与恢复', path: 'docs/development/contracts/N18-02-REGIONAL-RESIDENTS.md' },
  { title: 'N12-11 Linux/macOS与无头运行', path: 'docs/development/contracts/N12-11-DESKTOP-PLATFORMS.md' },
  { title: 'N11-01 分层职责、依赖与行为基线', path: 'docs/development/contracts/N11-01-LAYERED-BASELINE.md' },
  { title: 'N11-02 平台实现提取合同', path: 'docs/development/contracts/N11-02-PLATFORM-EXTRACTION.md' },
  { title: 'N11-03 模拟 Servers 与 World Systems', path: 'docs/development/contracts/N11-03-SIMULATION-SYSTEMS.md' },
  { title: 'C11-A7 快照与分区观察一致性', path: 'docs/development/contracts/C11-A7-SNAPSHOT-STREAMING.md' },
  { title: 'C11-A6 视觉、UI与音频投影所有权', path: 'docs/development/contracts/C11-A6-PROJECTION-OWNERSHIP.md' },
  { title: 'C11-A5 会话替换与 Studio 命令所有权', path: 'docs/development/contracts/C11-A5-SESSION-COMMAND-OWNERSHIP.md' },
  { title: 'C11-A4 框架依赖、准入与冷准备收敛', path: 'docs/development/contracts/C11-A4-FRAMEWORK-CONSOLIDATION.md' },
  { title: 'C11-A3 启动与暂停恢复长帧', path: 'docs/development/contracts/C11-A3-FRAME-TAILS.md' },
  { title: 'C11-A1 通用效果执行时钟与局部清理', path: 'docs/development/contracts/C11-A1-EFFECT-EXECUTION-CLOCK.md' },
  { title: 'C11-A2 重复导入输入退休与大型模型源格式', path: 'docs/development/contracts/C11-A2-IMPORT-INPUT-RETIREMENT.md' },
  { title: 'C11-A2 已应用素材版本迁移', path: 'docs/development/contracts/C11-A2-VERSION-TRANSITION.md' },
    { title: 'C11-A2 内容共享的纹理交付', path: 'docs/development/contracts/C11-A2-SHARED-TEXTURE-DELIVERY.md' },
  { title: 'C11-A2 失败构建与纹理取消的输出生命周期', path: 'docs/development/contracts/C11-A2-FAILED-OUTPUT-LIFECYCLE.md' },
  { title: 'C11-A1 已提交运动驱动的脚步效果', path: 'docs/development/contracts/C11-A1-FOOTSTEPS.md' },
  { title: 'C11-A1 角色下坡滑动标记', path: 'docs/development/contracts/C11-A1-CHARACTER-SLIDE-FLAG.md' },
  { title: 'C11-A1 复合点光预览与生命周期', path: 'docs/development/contracts/C11-A1-LIGHT-CUES.md' },
  { title: 'C10-A1 版本化场景光照探针', path: 'docs/development/contracts/C10-A1-LIGHT-PROBES.md' },
  { title: 'C04-A2 恢复时 UI Sprite 缓冲交接', path: 'docs/development/contracts/C04-A2-UI-SPRITE-RESTORE.md' },
  { title: 'C04-A1 原生会话画质', path: 'docs/development/contracts/C04-A1-RENDER-QUALITY.md' },
  { title: 'C04-A2 读档成本', path: 'docs/development/contracts/C04-A2-RESTORE-COST.md' },
  { title: 'C04-A2 恢复与视觉准备', path: 'docs/development/contracts/C04-A2-SOLVER-VISUAL-RESTORE.md' },
  { title: 'C04-A2 后台准入与源会话', path: 'docs/development/contracts/C04-A2-ADMISSION-SOURCE-RESTORE.md' },
  { title: 'C04-A2 检查点解码', path: 'docs/development/contracts/C04-A2-CHECKPOINT-DECODE.md' },
  { title: 'C04-A2 源会话身份', path: 'docs/development/contracts/C04-A2-SOURCE-IDENTITY.md' },
  { title: 'C04-A2 恢复准入复用', path: 'docs/development/contracts/C04-A2-ADMITTED-WORLD-RESTORE.md' },
  { title: 'C04-A2 源准入复用', path: 'docs/development/contracts/C04-A2-RETAINED-SOURCE-ADMISSION.md' },
  { title: 'C04-A2 冷源姿态准入', path: 'docs/development/contracts/C04-A2-PHYSICS-POSE-ADMISSION.md' },
  { title: 'C04-A2 恢复源定义', path: 'docs/development/contracts/C04-A2-RESTORE-SOURCE-DEFINITION.md' },
  { title: 'C04-A2 恢复装配去重', path: 'docs/development/contracts/C04-A2-RESTORE-ASSEMBLY.md' },
  { title: 'C04-A2 宿主恢复定义', path: 'docs/development/contracts/C04-A2-HOST-RESTORE-DEFINITION.md' },
  { title: 'C04-A2 借用视觉初始化', path: 'docs/development/contracts/C04-A2-BORROWED-VISUAL-INITIALIZATION.md' },
  { title: 'C04-A2 恢复状态校验', path: 'docs/development/contracts/C04-A2-RESTORE-STATE-VALIDATION.md' },
  { title: 'C04-A2 冷世界所有权移交', path: 'docs/development/contracts/C04-A2-OWNED-WORLD-RESTORE.md' },
  { title: 'C04-A2 输出投影准备', path: 'docs/development/contracts/C04-A2-OUTPUT-PROJECTION-PREPARATION.md' },
  { title: 'C04-A2 恢复展示上下文', path: 'docs/development/contracts/C04-A2-RESTORE-CONTEXT-PUBLICATION.md' },
  { title: 'C05-A6.4.3.2.3 原生源接续', path: 'docs/development/contracts/C05-A6-NATIVE-HANDOFF.md' },
  { title: 'C05-A6.4.3.2.2 原生变换预览', path: 'docs/development/contracts/C05-A6-NATIVE-TRANSFORM.md' },
  { title: 'C05-A6.4.3.2 原生画面选择', path: 'docs/development/contracts/C05-A6-NATIVE-SELECTION.md' },
  { title: 'C05-A6.4.3 原生场景观察视角', path: 'docs/development/contracts/C05-A6-NATIVE-EDITOR-VIEW.md' },
  { title: 'C05-A6.4.2.2 编辑贴图分级预览', path: 'docs/development/contracts/C05-A6-EDITOR-PREVIEW-TIERS.md' },
  { title: 'C05-A6.4.2 编辑资源驻留', path: 'docs/development/contracts/C05-A6-EDITOR-RESIDENCY.md' },
  { title: 'C05-A6.4 场景引擎画面', path: 'docs/development/contracts/C05-A6-SCENE-RENDER-PREVIEW.md' },
  { title: 'C05-A5.2 UI 内容高度', path: 'docs/development/contracts/C05-A5-CONTENT-HEIGHT.md' },
  { title: 'C05-A5.2.2 纵向布局依赖', path: 'docs/development/contracts/C05-A5-COLUMN-DEPENDENCIES.md' },
  { title: 'C05-A5.3 视口适配', path: 'docs/development/contracts/C05-A5-VIEWPORT-ADAPTATION.md' },
  { title: 'C05-A6.1 场景子树复用', path: 'docs/development/contracts/C05-A6-PREFAB-SUBTREE.md' },
  { title: 'C05-A6.2 Inspector 引用归属', path: 'docs/development/contracts/C05-A6-INSPECTOR-REFERENCES.md' },
  { title: 'C05-A6.3 源格式与完整项目准入', path: 'docs/development/contracts/C05-A6-SOURCE-FORMAT.md' },
  { title: 'C05-A5 UI 容器布局', path: 'docs/development/contracts/C05-A5-CONTAINER-LAYOUT.md' },
  { title: 'C05-A3 UI 皮肤与复用', path: 'docs/development/contracts/C05-A3-UI-SKINS.md' },
  { title: 'C05-A4 UI 文本排版', path: 'docs/development/contracts/C05-A4-TEXT-LAYOUT.md' },
  { title: 'C05-A2 UI 节点结构与画布编辑', path: 'docs/development/contracts/C05-A2-UI-STRUCTURE.md' },
  { title: 'C05-A1 原生 UI 文档创作', path: 'docs/development/contracts/C05-A1-NATIVE-UI-AUTHORING.md' },
  { title: 'C09-A4 分区持久化与恢复', path: 'docs/development/contracts/C09-A4-PARTITION-PERSISTENCE.md' },
  { title: 'C09-A3.3 静态导航驻留与跨区路径', path: 'docs/development/contracts/C09-A3-NAVIGATION-RESIDENCY.md' },
  { title: 'C09-A3 权威活动范围与局部更新', path: 'docs/development/contracts/C09-A3-ACTIVITY.md' },
  { title: 'C09-A3.2 跨区引用与物理驻留', path: 'docs/development/contracts/C09-A3-PHYSICS-RESIDENCY.md' },
  { title: '引擎差距与 Demo 验证序列', path: 'docs/development/ENGINE-GAP-CLOSURE.md' },
  { title: 'C08 可复用环境预设', path: 'docs/development/contracts/C08-ENVIRONMENT-PRESETS.md' },
  { title: '引擎建设总纲', path: plan.specification },
  { title: '运行框架架构决策', path: plan.architectureRevision.decision },
  {
    title: '目标架构与状态归属',
    path: plan.architectureRevision.mainlineOrganization.document,
  },
  {
    title: '模块与接口实现规格',
    path: plan.architectureRevision.implementationSpec,
  },
  {
    title: '代码组织与结构收敛',
    path: plan.architectureRevision.codeOrganization.document,
  },
  {
    title: 'N10-01 运行会话合同',
    path: 'docs/development/contracts/N10-01-RUNNING-SESSION.md',
  },
  {
    title: 'N10-02 输入与可见交互合同',
    path: 'docs/development/contracts/N10-02-INPUT-INTERACTION.md',
  },
  {
    title: 'N10-03 控制规则与权威系统合同',
    path: 'docs/development/contracts/N10-03-CONTROL-SYSTEMS.md',
  },
  {
    title: 'N10-04 版本化提交与类型化输出合同',
    path: 'docs/development/contracts/N10-04-COMMIT-OUTPUT.md',
  },
  {
    title: 'N10-05 视觉场景与准备结果合同',
    path: 'docs/development/contracts/N10-05-VISUAL-PREPARATION.md',
  },
  { title: 'N10-06 音频资源存储服务合同', path: 'docs/development/contracts/N10-06-DOMAIN-SERVICES.md' },
  { title: 'N10-07 普通入口与宿主装配合同', path: 'docs/development/contracts/N10-07-ORDINARY-COMPOSITION.md' },
  { title: 'N10-08 执行模型与成本合同', path: 'docs/development/contracts/N10-08-EXECUTION-MODEL.md' },
  { title: 'N08-09 平台后端与画面就绪合同', path: 'docs/development/contracts/N08-09-PLATFORM-CADENCE.md' },
  { title: '验收与测量规格', path: plan.architectureRevision.validationSpec },
  { title: '既有执行约束', path: plan.architectureRevision.priorDecision },
  { title: '开发 Checklist', path: plan.checklist },
  { title: '当前代码基线', path: plan.baseline },
  { title: '基线源码绑定', path: 'docs/development/ENGINE-BASELINE.json' },
  { title: '机器计划', path: 'docs/development/ENGINE-PLAN.json' },
  { title: '废弃研究站创作与交互纵切', path: 'docs/development/RESEARCH-STATION-DEMO.md' },
  { title: '重置与历史隔离', path: plan.resetRecord },
  { title: 'V01 HDR 成像合同', path: 'docs/development/HDR-IMAGING.md' },
  { title: 'V14 可复用视觉天气', path: 'docs/development/contracts/WEATHER.md' },
  { title: 'V02 环境照明合同', path: 'docs/development/ENVIRONMENT-LIGHTING.md' },
  { title: 'V03 粒子介质与尺度合同', path: 'docs/development/PARTICLE-MEDIUM.md' },
  { title: 'V04 破损几何与水面交互合同', path: 'docs/development/DESTRUCTION-WATER.md' },
  { title: 'V05 公共绑定与效果通道组合合同', path: 'docs/development/RENDER-PIPELINE-COMPOSITION.md' },
  { title: 'V06 资源依赖与输出获取调度合同', path: 'docs/development/RENDER-DEPENDENCY-SCHEDULING.md' },
  { title: 'V07 效果资源准备、生命周期与统计所有权合同', path: 'docs/development/RENDER-RESOURCE-OWNERSHIP.md' },
  { title: 'V08 模块装配与帧准备合同', path: 'docs/development/RENDER-MODULE-PREPARATION.md' },
  { title: 'V09 参考光照、微表面与地形材质组合', path: 'docs/development/REFERENCE-MATERIAL-QUALITY.md' },
  { title: 'V11 世界空间环境可见度', path: 'docs/development/WORLD-ENVIRONMENT-VISIBILITY.md' },
  { title: 'V11-P1 渲染命令与动画提交', path: 'docs/development/WORLD-VISIBILITY-PERFORMANCE.md' },
  { title: 'V12 持续烟尘与爆炸余效', path: 'docs/development/LINGERING-BATTLE-DUST.md' },
  { title: 'V12-C1 扬尘冲击与连续消散', path: 'docs/development/DUST-IMPULSE-CONTINUITY.md' },
  { title: 'V10 空间遮蔽与单次漫反射补光', path: 'docs/development/SPATIAL-LIGHTING.md' },
  { title: 'V13 可复用昼夜、天空与夜间照明', path: 'docs/development/contracts/DAY-NIGHT.md' },
  { title: 'G01–G07 登陆战斗、运行优化与炮台机械反馈', path: plan.gameplaySlices.specification },
  { title: 'G07 资源生命周期、动画冷准备与供弹重复工作', path: 'docs/development/contracts/G07-RESOURCE-AND-FEED.md' },
  { title: 'Demo 驱动的通用能力沉淀', path: 'docs/development/ENGINE-CAPABILITY-CONSOLIDATION.md' },
  { title: 'C06 共享静态素材库与跨项目交付', path: 'docs/development/contracts/C06-SHARED-ASSET-LIBRARY.md' },
  { title: 'C07 独立素材库管理与按需项目交付', path: 'docs/development/contracts/C07-INDEPENDENT-ASSET-MANAGER.md' },
  { title: 'C01-A2 版本化纹理派生交付', path: 'docs/development/contracts/C01-TEXTURE-DELIVERY.md' },
  { title: 'C01-A3 连发准备与读取等待', path: 'docs/development/contracts/C01-PREPARATION-WORK.md' },
  { title: 'C01-A4 动态准备与资源就绪边界', path: 'docs/development/contracts/C01-FRAME-DEPENDENCIES.md' },
  { title: 'C01-A5 蒙皮编码与实例更新', path: 'docs/development/contracts/C01-SKIN-INSTANCE-WORK.md' },
  { title: 'C01-A6 批次骨骼矩阵上传', path: 'docs/development/contracts/C01-PALETTE-BATCH.md' },
  { title: 'C01-A7 动态姿态与绑定重复工作', path: 'docs/development/contracts/C01-POSE-BINDING-WORK.md' },
  { title: 'C01-A8 绘制需求、实例与命令工作', path: 'docs/development/contracts/C01-DRAW-INSTANCE-COMMAND.md' },
  { title: 'C01-A9 整帧提交等待与模拟积欠', path: 'docs/development/contracts/C01-SUBMISSION-WAIT.md' },
  { title: 'C01-A10 导航派生与连发渲染成本', path: 'docs/development/contracts/C01-NAVIGATION-RENDER-WORK.md' },
  { title: 'C01-A11 动画输出增量计账', path: 'docs/development/contracts/C01-ANIMATION-OUTPUT-ACCOUNTING.md' },
  { title: 'G08 炮击阵地、机枪协同与守方隐蔽', path: 'docs/development/CRATER-BEACHHEAD.md' },
];

export function engineStatusText() {
  return [
    `${plan.title} · ${plan.identity}`,
    `登记验收：${completedTasks}/${tasks.length}；${milestones.length} 个里程碑；既有结果仅覆盖其来源范围`,
    `起点：${plan.startingPoint}`,
    `下一项：${nextTask ? `${nextTask.id} ${nextTask.title}` : '全部任务已验收'}`,
    '按职责重建运行框架；旧 R/D 推进已取消，原验收及失败保留。',
    `Goal：${({ none: '当前无活动目标', complete: '上一目标已完成', active: '推进中', paused: '已暂停', blocked: '受阻' } as Record<string, string>)[enginePlan.goalService.currentStatus] ?? enginePlan.goalService.currentStatus}；文档完成不代表运行资格。`,
  ].join('\n');
}
