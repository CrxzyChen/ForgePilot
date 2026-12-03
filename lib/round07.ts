import type { RoadmapPhase } from './roadmap';

const definitions = [
  [
    'P41',
    '准备与视觉验收基线',
    [
      '开发规格、观察标准和范围一致',
      '新轮人类看板接线，保留 R6 带遗留闭合历史',
      '可执行检查验证条目编号、文档存在与初始状态',
    ],
  ],
  [
    'P42',
    '连续网格与曲面',
    [
      '版本化控制网格、稳定拓扑身份、迁移和非法输入诊断',
      '人机共享选中/移动/挤出/分割命令与原子回滚',
      '对称、细分及法线生成，连续道具曲面纵向示例',
      '曲线、渐变截面扫掠/放样、厚度与道具部件示例',
      '原生网格交互、异步预览、预算/取消/重开和多视角观察',
    ],
  ],
  [
    'P43',
    'UV、贴图与材质资源',
    [
      '独立材质源、旧数据迁移、稳定槽位与共享/独立变体',
      'UV 源、接缝、展开/投影、岛编辑/打包和检查图',
      '多通道、颜色空间、采样、切线与贴图依赖校验',
      'opaque/mask/blend、双面、自发光和透明排序实测',
      '原生材质/UV 编辑器与生成工具绑定、事务/撤销/观察',
    ],
  ],
  [
    'P44',
    '材质与风格化渲染',
    [
      'Toon 分段/阈值/柔化/阴影色和基础光照材质',
      '描边、面部阴影方向与法线控制',
      '灯光、环境、阴影、显示变换与可复现预览设置',
      '编辑器/场景/原生 Player 材质与灯光一致性',
      '外部导出降级报告、项目保真、性能和异常资源诊断',
    ],
  ],
  [
    'P45',
    '内置 Copilot 真实制作',
    [
      'MCP 能力发现、局部查询与项目 Skills 全流程覆盖',
      '参考/设计任务书、来源许可记录、空白项目和真实线程绑定',
      '道具建模或授权模型编辑：多视角轮廓、连续性与修改轨迹',
      'UV/材质/灯光阶段：视觉观察、局部修复与事务证据',
      '内置 Copilot 绑定游戏资源、测试和打包，保留人工参与记录',
    ],
  ],
  [
    'P46',
    '交付',
    [
      '完整可编辑项目和依赖闭包、重开/重新构建一致',
      '解压运行包、独立环境检查和三消费端视觉对照',
      '工具链验收场景、未解决缺陷和用户明确确认',
      'Studio 构建、源码/产物哈希、许可及已知限制',
      '汇总逐项证据并更新看板，未通过项不得标完成',
    ],
  ],
] as const;

/** Prepared for the shared roadmap; not a claim that the hosted board is updated. */
export const round07Phases: RoadmapPhase[] = definitions.map(
  ([code, title, labels]) => ({
    code,
    title,
    track: 'R7',
    kind: code === 'P41' ? 'preparation' : 'delivery',
    status: 'completed',
    duration: '按证据推进',
    outcome: title,
    gate: '逐项工具链证据；人物建模验收已取消，不等于通过。道具或授权模型验证真实制作、观察与交付闭环。',
    tasks: labels.map((label, index) => ({
      id: `${code}-${String(index + 1).padStart(2, '0')}`,
      label,
      done: true,
    })),
  }),
);

export const round07Documents = [
  { title: '开发规格', file: 'docs/rounds/ROUND-07-CHARACTER-AUTHORING.md' },
  { title: 'Checklist', file: 'docs/rounds/ROUND-07-CHECKLIST.md' },
  { title: '视觉验收', file: 'docs/testing/ROUND-07-VISUAL-ACCEPTANCE.md' },
  { title: '人类进度', file: 'docs/testing/ROUND-07-HUMAN-BOARD.md' },
] as const;
