import type { RoadmapPhase } from './roadmap';

export const round10Phases: RoadmapPhase[] = [
  {
    code: 'P64',
    track: 'R10',
    title: '归属、依赖与结构基线',
    duration: '按证据推进',
    status: 'completed',
    kind: 'delivery',
    outcome: '归属、依赖与结构基线落位并获得可复核证据',
    gate: '本阶段3项全部适用断言通过；缺证据、必测忽略和未实现检查器均不能完成。',
    tasks: [
      {
        id: 'P64-01',
        label: '生产模块归属与结构基线',
        done: true,
      },
      {
        id: 'P64-02',
        label: '依赖矩阵与扩展接口边界',
        done: true,
      },
      {
        id: 'P64-03',
        label: '测试身份与施工分批清单',
        done: true,
      },
    ],
  },
  {
    code: 'P65',
    track: 'R10',
    title: 'SDK、契约与编译',
    duration: '按证据推进',
    status: 'completed',
    kind: 'delivery',
    outcome: 'SDK、契约与编译落位并获得可复核证据',
    gate: '本阶段3项全部适用断言通过；缺证据、必测忽略和未实现检查器均不能完成。',
    tasks: [
      {
        id: 'P65-01',
        label: '现有 SDK 源与模板安装归位',
        done: true,
      },
      {
        id: 'P65-02',
        label: '现有共享类型与契约归位',
        done: true,
      },
      {
        id: 'P65-03',
        label: '现有项目准入与编译器归位',
        done: true,
      },
    ],
  },
  {
    code: 'P66',
    track: 'R10',
    title: 'Studio 宿主、呈现与控制',
    duration: '按证据推进',
    status: 'completed',
    kind: 'delivery',
    outcome: 'Studio 宿主、呈现与控制落位并获得可复核证据',
    gate: '本阶段3项全部适用断言通过；缺证据、必测忽略和未实现检查器均不能完成。',
    tasks: [
      {
        id: 'P66-01',
        label: '现有运行宿主与会话归位',
        done: true,
      },
      {
        id: 'P66-02',
        label: '现有 Studio 呈现适配归位',
        done: true,
      },
      {
        id: 'P66-03',
        label: '现有语义工具与编排接线',
        done: true,
      },
    ],
  },
  {
    code: 'P67',
    track: 'R10',
    title: 'Rust 世界、脚本与运行编排',
    duration: '按证据推进',
    status: 'completed',
    kind: 'delivery',
    outcome: 'Rust 世界、脚本与运行编排落位并获得可复核证据',
    gate: '本阶段3项全部适用断言通过；缺证据、必测忽略和未实现检查器均不能完成。',
    tasks: [
      {
        id: 'P67-01',
        label: '现有 Rust 基础类型与世界拆分',
        done: true,
      },
      {
        id: 'P67-02',
        label: '现有 QuickJS 执行与绑定拆分',
        done: true,
      },
      {
        id: 'P67-03',
        label: '现有运行库与两端宿主接线',
        done: true,
      },
    ],
  },
  {
    code: 'P68',
    track: 'R10',
    title: '门禁、开发规范与整轮验收',
    duration: '按证据推进',
    status: 'completed',
    kind: 'delivery',
    outcome: '门禁、开发规范与整轮验收落位并获得可复核证据',
    gate: '本阶段3项全部适用断言通过；缺证据、必测忽略和未实现检查器均不能完成。',
    tasks: [
      {
        id: 'P68-01',
        label: '框架依赖门禁与负例',
        done: true,
      },
      {
        id: 'P68-02',
        label: '测试组织与 AI 开发指令',
        done: true,
      },
      {
        id: 'P68-03',
        label: '框架结构与迁移回归总验收',
        done: true,
      },
    ],
  },
];

export const round10Documents = [
  {
    title: 'R10 架构整理开发文档',
    file: 'docs/rounds/ROUND-10-ARCHITECTURE.md',
  },
  {
    title: 'R10 架构整理 Checklist',
    file: 'docs/rounds/ROUND-10-ARCHITECTURE-CHECKLIST.md',
  },
  {
    title: 'R10 逐项验收标准',
    file: 'docs/testing/ROUND-10-ARCHITECTURE-CRITERIA.md',
  },
  {
    title: 'R10 进度与证据规则',
    file: 'docs/testing/ROUND-10-ARCHITECTURE-BOARD.md',
  },
  {
    title: 'R10 机器施工计划',
    file: 'docs/design/R10-ARCHITECTURE-PLAN.json',
  },
  {
    title: '新架构目录与依赖决策',
    file: 'docs/architecture/0029-engine-architecture-layout.md',
  },
  {
    title: '唯一 Game SDK 与引擎权责',
    file: 'docs/architecture/0028-single-game-sdk-and-engine-ownership.md',
  },
  {
    title: 'Game SDK 架构合同',
    file: 'docs/design/GAME-SDK-ARCHITECTURE.json',
  },
  {
    title: '当前源码与目标位置',
    file: 'docs/rounds/ROUND-10-ARCHITECTURE-SOURCE-MAP.md',
  },
];

export const round10Meta = {
  ownerAccepted: false,
  activeTrack: 'R10',
  currentRound: 'ROUND 10',
  objective: '框架结构与依赖整理',
  baselineRelease: '工程清理与框架整理已完成',
  estimate: '固定 5 阶段 · 15 项 · 框架验收完成',
  acceptanceSummary:
    'P64–P68 框架整理验收 15/15。现有模块、职责和依赖按证据落位；不实现功能或性能优化；静态身份、原有忽略和缺陷不计能力通过。',
  phaseRange: 'P64–P68 · 5 个架构整理阶段',
  firstGame:
    '归属与基线 → SDK与契约 → Studio职责 → Rust拆分 → 依赖门禁与总验收',
  progressRule:
    '固定15项；全部适用断言、用例结果和修订证据通过后计1项；既有清理、文档和历史证据不自动勾选。',
} as const;

export const round10Findings = [
  '唯一Game SDK与Game IR权威保持；本轮把接受的权责落到模块和目录。',
  'Rust世界、QuickJS绑定和运行编排分离；Player与Studio使用同一运行库。',
  '编译准入、运行宿主、呈现适配及AI控制面各有明确依赖。',
  '只整理框架；已有功能只搬迁与回归，缺功能和既有缺陷登记后续。',
  '本轮不实现功能、算法、SDK新API或性能优化；架构门禁与构建接线属于框架治理。',
] as const;

export const round10Risks = [
  {
    title: '拆分改变运行语义',
    level: '高',
    response: '保留稳定案例身份，比较状态、事件、保存恢复和失败隔离。',
  },
  {
    title: '只移动文件未约束依赖',
    level: '高',
    response: '依赖矩阵约束真实TS/Cargo依赖，以禁止依赖反例验证门禁。',
  },
  {
    title: '施工范围混入功能建设',
    level: '高',
    response: '按框架workKind检查任务；缺能力不补齐，未实现扩展点不虚报成功。',
  },
] as const;
