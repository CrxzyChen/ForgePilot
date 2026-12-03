import type { RoadmapPhase } from './roadmap';

export const round06Phases: RoadmapPhase[] = [
  {
    code: 'P34',
    title: 'R6 范围、架构与验收基线',
    kind: 'preparation',
    outcome: '冻结独立模型编辑视图、资源边界和游戏闭环；文档完成不计产品完成。',
    gate: '规格、ADR、Checklist、观察协议和看板一致；P35–P40 不提前勾选，R5 独立验收仍为 NOT_RUN。',
    tasks: [
      {
        id: 'P34-01',
        label: '发布开发规格与范围边界',
        done: true,
      },
      {
        id: 'P34-02',
        label: '发布模型源数据与资源生命周期 ADR',
        done: true,
      },
      {
        id: 'P34-03',
        label: '发布带稳定编号的 Checklist',
        done: true,
      },
      {
        id: 'P34-04',
        label: '发布人类观察旅程与未执行结果模板',
        done: true,
      },
      {
        id: 'P34-05',
        label: '通过可执行文档与看板合同检查',
        done: true,
      },
    ],
    track: 'R6',
    duration: '准备',
    status: 'completed',
  },
  {
    code: 'P35',
    title: '文件化模型与确定性几何构建',
    kind: 'delivery',
    outcome: '模型配方能生成真实网格，支持稳定部件和精确局部修改。',
    gate: '桌面加宽但抽屉不变；重开、重复构建和跨进程哈希一致；非法几何或超预算失败且不改旧资源。',
    tasks: [
      {
        id: 'P35-01',
        label: '冻结 Model Recipe Schema、单位、版本迁移与稳定 ID',
        done: true,
      },
      {
        id: 'P35-02',
        label: '实现基础几何、层级、变换、阵列和简单轮廓挤出',
        done: true,
      },
      {
        id: 'P35-03',
        label: '实现有界参数依赖与部件引用，拒绝循环和悬空引用',
        done: true,
      },
      {
        id: 'P35-04',
        label: '实现共享命令、预览、原子 ChangeSet、冲突及精确回滚',
        done: true,
      },
      {
        id: 'P35-05',
        label: '完成无头构建、取消、缓存、诊断和几何预算门禁',
        done: true,
      },
    ],
    track: 'R6',
    duration: '按门禁推进',
    status: 'completed',
  },
  {
    code: 'P36',
    title: 'Studio 模型编辑器与人类操作',
    kind: 'delivery',
    outcome:
      '在现有 Studio 文档区建模，复用部件树、Inspector、Copilot 和源码管理。',
    gate: '用户无需外部建模软件完成桌子制作与局部修改；保存/脏标签/关闭/撤销一致，960×640 与 150% 缩放及拖动门禁通过。',
    tasks: [
      {
        id: 'P36-01',
        label: '接通新建/打开模型、文档标签、保存和关闭保护',
        done: true,
      },
      {
        id: 'P36-02',
        label: '实现真实网格预览、Orbit/Pan/Zoom、选中和变换工具',
        done: true,
      },
      {
        id: 'P36-03',
        label: '接通部件树、材质槽、参数 Inspector 与语义选中上下文',
        done: true,
      },
      {
        id: 'P36-04',
        label: '处理加载、空态、失败、取消、外部修改和失效预览',
        done: true,
      },
      {
        id: 'P36-05',
        label: '通过主题、键盘、尺寸缩放、反馈延迟和资源释放门禁',
        done: true,
      },
    ],
    track: 'R6',
    duration: '按门禁推进',
    status: 'completed',
  },
  {
    code: 'P37',
    title: '模型成为项目资源并在运行时使用',
    kind: 'delivery',
    outcome:
      '本地配方与外部 GLB/glTF/OBJ 都能进入模型编辑、项目资源、场景/Prefab、独立 Player 和游戏包。',
    gate: '两个实例共享更新，独立变体只影响自己；行为/碰撞不丢失；GLB 导出重导入和真实 Player 都不退化为占位立方体。',
    tasks: [
      {
        id: 'P37-01',
        label: '接通资源清单、源文件/产物哈希、导入设置与来源记录',
        done: true,
      },
      {
        id: 'P37-02',
        label: '实现命名部件、UV 与基础材质贴图的 GLB 子集导出及校验重导入',
        done: true,
      },
      {
        id: 'P37-03',
        label: '接通场景/Prefab 稳定资源引用、共享更新及独立变体',
        done: true,
      },
      {
        id: 'P37-04',
        label: '补齐任意静态网格在编辑器、Runtime 和原生 Player 的一致显示',
        done: true,
      },
      {
        id: 'P37-05',
        label: '验证缺失资源、碰撞边界、回滚、缓存失效和旧项目兼容',
        done: true,
      },
      {
        id: 'P37-06',
        label: '实现外部 GLB/glTF/OBJ 导入及格式/材质兼容性报告',
        done: true,
      },
      {
        id: 'P37-07',
        label: '实现模型依赖快照、贴图收集、单位转换和安全预算',
        done: true,
      },
      {
        id: 'P37-08',
        label: '实现 imported mesh 编辑覆盖层、稳定映射和冲突式重导入',
        done: true,
      },
      {
        id: 'P37-09',
        label: '接通人类/Copilot 同一导入、编辑、重导入及撤销命令',
        done: true,
      },
      {
        id: 'P37-10',
        label: '通过三格式外部样本、运行打包及导入失败恢复门禁',
        done: true,
      },
    ],
    track: 'R6',
    duration: '按门禁推进',
    status: 'completed',
  },
  {
    code: 'P38',
    title: 'Copilot 建模工具、模型控制与项目知识',
    kind: 'delivery',
    outcome:
      '同一个 Copilot 用语义工具创建、观察、修改、构建和引用模型，无鼠标脚本依赖。',
    gate: '新项目内置说明足以完成未见过的模型要求；工具结果包含进度、预览和诊断，重试不重复写入，UI 与 Agent 结果一致。',
    tasks: [
      {
        id: 'P38-01',
        label: '发布模型命令发现、查询、预览、修改、构建与观察 MCP 能力',
        done: true,
      },
      {
        id: 'P38-02',
        label: '初始化 AGENTS 与建模/风格/资源使用 Skills 和能力说明',
        done: true,
      },
      {
        id: 'P38-03',
        label: '实现选择上下文、部件差异、多视角预览与结构化质量报告',
        done: true,
      },
      {
        id: 'P38-04',
        label: '串联 Goal/Plan、任务取消恢复、幂等、权限和审计',
        done: true,
      },
      {
        id: 'P38-05',
        label: '完成 UI/工具同命令结果对照及未知能力拒绝门禁',
        done: true,
      },
      {
        id: 'P38-06',
        label: '接通 OpenAI Codex 完整动态模型目录及账号隔离',
        done: true,
      },
      {
        id: 'P38-07',
        label: '实现模型菜单刷新、读取时间、缓存失效与错误反馈',
        done: true,
      },
      {
        id: 'P38-08',
        label: '实现模型与接口推理档位原子联动及附件兼容校验',
        done: true,
      },
      {
        id: 'P38-09',
        label: '验证轮次参数、会话恢复与 Goal/重试的模型切换语义',
        done: true,
      },
      {
        id: 'P38-10',
        label: '通过模型控制协议、真实 Electron 与账号会话门禁',
        done: true,
      },
    ],
    track: 'R6',
    duration: '按门禁推进',
    status: 'completed',
  },
  {
    code: 'P39',
    title: '内置 Copilot 完成游戏资产闭环',
    kind: 'delivery',
    outcome:
      'Copilot 制作粮仓模型、保存资源、接入交互与游戏场景，并完成测试和打包。',
    gate: '只给高层需求，由 Studio 内置 Copilot 完成模型→资源→游戏行为→运行观察→修复→双配置游戏包；外部代写不计通过。',
    tasks: [
      {
        id: 'P39-01',
        label: '固定空白 3D 项目、任务纸、风格和预算/权限边界',
        done: false,
      },
      {
        id: 'P39-02',
        label: '由内置 Copilot 制作粮仓、围墙及可复用模型资源',
        done: false,
      },
      {
        id: 'P39-03',
        label: '由内置 Copilot 添加接近/占领/计数及重开等最小游戏行为',
        done: false,
      },
      {
        id: 'P39-04',
        label: '实际观察修改前后模型与行为，生成测试并自行修复问题',
        done: false,
      },
      {
        id: 'P39-05',
        label: '产出 Development/Release 双包并完成移机、重开和运行验证',
        done: false,
      },
    ],
    track: 'R6',
    duration: '按门禁推进',
    status: 'planned',
  },
  {
    code: 'P40',
    title: '独立验收、回归与发布',
    kind: 'delivery',
    outcome:
      '独立用户能使用已安装 Studio 完成制作与交接，交付可追溯的候选版本。',
    gate: 'Journeys A–F 逐项执行，无 Blocker/High；未知不算通过；发布包绑定干净源码、真实运行和独立观察结果。',
    tasks: [
      {
        id: 'P40-01',
        label: '完成 R5/Tank/2D/3D、导入/构建/许可/安全全量回归',
        done: false,
      },
      {
        id: 'P40-02',
        label: '构建干净源码 Studio 包，验证 ZIP、运行时与许可文件',
        done: false,
      },
      {
        id: 'P40-03',
        label: '独立观察者执行 A–F 并记录卡点、干预、结果和证据',
        done: false,
      },
      {
        id: 'P40-04',
        label: '修复 Blocker/High 并在新配置复测对应旅程',
        done: false,
      },
      {
        id: 'P40-05',
        label: '交付源码/Studio/示例/游戏包/哈希/限制和负责人验收记录',
        done: false,
      },
    ],
    track: 'R6',
    duration: '按门禁推进',
    status: 'planned',
  },
];

export const round06Journeys = [
  {
    id: 'A',
    title: '人类在模型编辑器制作与局部修改',
    phases: ['P35', 'P36'],
    steps:
      '新建带三个抽屉的书桌；加宽桌面但抽屉尺寸不变；只改第二个把手；撤销、保存、关闭并重开。检查部件 ID、参数和结果，没有外部建模工具。',
    result: 'NOT_RUN',
    evidenceCount: 0,
  },
  {
    id: 'B',
    title: '模型资源、共享实例与变体',
    phases: ['P37'],
    steps:
      '逐一导入外部 GLB/glTF/OBJ，检查部件、尺寸和贴图；保存重开并重导入。两个共享实例跟随更新，独立变体单独修改；脚本、碰撞和无冲突覆盖保留，歧义不静默错绑。',
    result: 'NOT_RUN',
    evidenceCount: 0,
  },
  {
    id: 'C',
    title: '内置 Copilot 无指导完成制作到游戏',
    phases: ['P38', 'P39'],
    steps:
      '只给高层需求和外部资产：制作新模型并自行导入 GLB/glTF/OBJ、调整部件/材质、加入游戏行为、运行修复与打包。内置 Copilot 自行读知识；外层 Agent 不代导入或编写游戏。',
    result: 'NOT_RUN',
    evidenceCount: 0,
  },
  {
    id: 'D',
    title: '失败、中断与恢复',
    phases: ['P35', 'P37', 'P38'],
    steps:
      '隔离项目验证非法尺寸、依赖缺失、目录逃逸、未知扩展、重导入歧义、暂不支持的格式与取消恢复；错误可定位，旧资源不丢失，不静默丢材质或执行外部程序。',
    result: 'NOT_RUN',
    evidenceCount: 0,
  },
  {
    id: 'E',
    title: '真实游戏与独立安装包',
    phases: ['P37', 'P39', 'P40'],
    steps:
      '三种导入模型在实际游戏中正确显示并保留玩法；移走原始测试素材目录，项目可离线重开，Development/Release ZIP 无全局 Node/Codex/Blender 也能运行，贴图与来源齐全。',
    result: 'NOT_RUN',
    evidenceCount: 0,
  },
  {
    id: 'F',
    title: '人机协作与编辑体验',
    phases: ['P36', 'P38', 'P40'],
    steps:
      '人类选中部件让 Copilot 修改，保留未保存编辑并检验冲突；刷新 OpenAI 模型目录、切换模型/推理强度，核对本轮/下一轮、Goal 续跑与会话恢复；960×640 和 150% 缩放及键盘可用。',
    result: 'NOT_RUN',
    evidenceCount: 0,
  },
] as const;

export const round06Documents = [
  {
    label: 'P38 阶段验收汇总',
    file: 'docs/testing/P38-ACCEPTANCE.md',
  },
  {
    label: 'P38-09/10 轮次恢复与真实模型控制验收',
    file: 'docs/testing/P38-09-10-ACCEPTANCE.md',
  },
  {
    label: 'P38-08 模型档位与附件兼容验收',
    file: 'docs/testing/P38-08-ACCEPTANCE.md',
  },
  {
    label: 'P38-07 模型目录刷新与反馈验收',
    file: 'docs/testing/P38-07-ACCEPTANCE.md',
  },
  {
    label: 'P38-06 动态目录与账号隔离验收',
    file: 'docs/testing/P38-06-ACCEPTANCE.md',
  },
  {
    label: 'P38-05 人类命令与 MCP 结果对照验收',
    file: 'docs/testing/P38-05-ACCEPTANCE.md',
  },
  {
    label: 'P38-04 Goal/Plan 建模编排验收',
    file: 'docs/testing/P38-04-ACCEPTANCE.md',
  },
  {
    label: 'P38-03 模型上下文与观察验收',
    file: 'docs/testing/P38-03-ACCEPTANCE.md',
  },
  {
    label: 'P38-02 项目建模知识初始化验收',
    file: 'docs/testing/P38-02-ACCEPTANCE.md',
  },
  {
    label: 'P38-01 模型 MCP 能力验收',
    file: 'docs/testing/P38-01-ACCEPTANCE.md',
  },
  {
    label: 'P38 统一门禁与模型控制进展',
    file: 'docs/testing/P38-MODEL-COPILOT-GATE.md',
  },
  {
    label: 'P38 内置 Copilot 建模证据',
    file: 'docs/testing/P38-LIVE-ENGINE-DISCOVERY.md',
  },
  {
    label: 'P38 独立构建与资源发布证据',
    file: 'docs/testing/P38-LIVE-MODEL-PUBLICATION.md',
  },
  {
    label: 'P38 场景身份与运行画面证据',
    file: 'docs/testing/P38-SCENE-IDENTITY-PROGRESS.md',
  },
  {
    label: '开发规格',
    file: 'docs/rounds/ROUND-06-MODEL-AUTHORING.md',
  },
  {
    label: '开发 Checklist',
    file: 'docs/rounds/ROUND-06-CHECKLIST.md',
  },
  {
    label: '人类观察协议',
    file: 'docs/testing/ROUND-06-HUMAN-OBSERVATION.md',
  },
  {
    label: '观察结果模板',
    file: 'docs/testing/ROUND-06-OBSERVATION-RESULT.template.json',
  },
  {
    label: '模型资源架构',
    file: 'docs/architecture/0025-ai-native-model-resources.md',
  },
  {
    label: '外部模型导入合同',
    file: 'docs/rounds/ROUND-06-MODEL-IMPORT.md',
  },
  {
    label: 'Copilot 模型与推理控制',
    file: 'docs/rounds/ROUND-06-COPILOT-MODELS.md',
  },
  {
    label: 'P35 底层验收证据',
    file: 'docs/testing/P35-ACCEPTANCE.md',
  },
  {
    label: 'P36-01 文档生命周期证据',
    file: 'docs/testing/P36-01-DOCUMENT-ACCEPTANCE.md',
  },
  {
    label: 'P36-02～04 编辑器验收证据',
    file: 'docs/testing/P36-02-04-EDITOR-ACCEPTANCE.md',
  },
  {
    label: 'P36-05 交互与性能验收证据',
    file: 'docs/testing/P36-05-ACCEPTANCE.md',
  },
  {
    label: 'P36 阶段验收汇总',
    file: 'docs/testing/P36-ACCEPTANCE.md',
  },
  {
    label: 'P37-01 模型资源发布验收',
    file: 'docs/testing/P37-01-ACCEPTANCE.md',
  },
  {
    label: 'P37-02 GLB 导出与重导入验收',
    file: 'docs/testing/P37-02-ACCEPTANCE.md',
  },
  {
    label: 'P37-03 共享资源与独立变体验收',
    file: 'docs/testing/P37-03-ACCEPTANCE.md',
  },
  {
    label: 'P37-04 静态网格跨端显示验收',
    file: 'docs/testing/P37-04-ACCEPTANCE.md',
  },
  {
    label: 'P37-04 渲染修复与测试过程',
    file: 'docs/testing/P37-04-RENDERING-PROGRESS.md',
  },
  {
    label: 'P37-05 资源恢复与兼容性验收',
    file: 'docs/testing/P37-05-ACCEPTANCE.md',
  },
  {
    label: 'P37-05 恢复修复与测试过程',
    file: 'docs/testing/P37-05-RECOVERY-PROGRESS.md',
  },
  {
    label: 'P37-06/07 外部导入基础验收',
    file: 'docs/testing/P37-06-07-ACCEPTANCE.md',
  },
  {
    label: 'P37 第三方导入样本与复现',
    file: 'docs/testing/P37-EXTERNAL-FIXTURES.md',
  },
  {
    label: 'P37-08/10 全矩阵与 MCP 补测证据',
    file: 'docs/testing/P37-IMPORT-FROZEN-GATE.md',
  },
  {
    label: 'P37-09 MCP 精确撤销验收',
    file: 'docs/testing/P37-09-MCP-ROLLBACK-PROGRESS.md',
  },
] as const;

export const round06ImportFormats = [
  {
    format: 'GLB',
    scope: 'R6 必须',
    status: 'NOT_RUN',
    detail: '静态网格、层级、UV、基础颜色与底色贴图',
  },
  {
    format: 'glTF',
    scope: 'R6 必须',
    status: 'NOT_RUN',
    detail: 'GLB 同等子集，收集本地 .bin 与贴图依赖',
  },
  {
    format: 'OBJ',
    scope: 'R6 必须',
    status: 'NOT_RUN',
    detail: '静态网格、分组、UV、MTL 基础颜色与贴图',
  },
  {
    format: 'FBX',
    scope: '后续适配',
    status: 'DEFERRED',
    detail: '本轮不直接导入，不自动调用外部转换器',
  },
  {
    format: '.blend',
    scope: '后续适配',
    status: 'DEFERRED',
    detail: '本轮不直接打开工程，不隐式依赖 Blender',
  },
] as const;
