import type { RoadmapPhase } from './roadmap';

const definitions = [
  [
    "P47",
    "协议与采样基线",
    [
      "冻结版本化骨架、蒙皮、片段与轨道协议及稳定语义 ID",
      "冻结坐标、单位、插值、缩放和资源预算，提供字段级诊断",
      "建立有来源记录的合法与非法通用测试资产",
      "实现固定 tick 无头采样，验证预期姿态与序列化重开",
      "提供共享查询/预览/校验命令与 MCP 基线，验证事务回滚",
    ],
  ],
  [
    "P48",
    "动画导入与运行",
    [
      "导入 GLB 骨架、绑定姿态、顶点权重及 TRS 片段，保留源和映射",
      "实现 GPU 蒙皮与动画包围盒，兼容既有静态资源",
      "支持独立实例播放、循环、暂停、定位与速度控制",
      "验证 Studio 与原生 Player 固定时刻姿态和画面一致",
      "提供导入/播放 MCP 与脚本接口，验证取消、重导入和重开",
    ],
  ],
  [
    "P49",
    "混合与游戏动画控制",
    [
      "实现状态机、参数、过渡及交叉淡入淡出",
      "实现混合树、动画分层、骨骼遮罩及附加动画",
      "实现骨骼挂点、动画事件与固定 tick 根运动",
      "验证循环边界、大步长、暂停和存档恢复不漏不重",
      "通过脚本和 MCP 完成上下身独立控制、机械挂点和确定性回放",
    ],
  ],
  [
    "P50",
    "时间轴与动画编辑",
    [
      "实现片段列表、时间轴、轨道、播放头和逐帧观察",
      "实现关键帧增删、插值编辑和片段裁剪",
      "实现状态机、过渡和动画分层编辑",
      "实现骨架、权重、包围盒与根运动轨迹可视化",
      "通过人机共享命令完成编辑、预览、撤销重做和重开验证",
    ],
  ],
  [
    "P51",
    "绑定与动作适配",
    [
      "实现骨架创建编辑、重新绑定与依赖诊断",
      "实现自动权重、绘制、镜像、归一化及影响数限制",
      "实现 IK 与约束，验证双骨链和机械臂",
      "实现动作重定向，验证不同体型骨架共享动作",
      "实现变形目标及动画，验证 MCP 修正、回滚和 Player 一致性",
    ],
  ],
  [
    "P52",
    "性能与通用交付",
    [
      "实现压缩与误差报告、骨骼/动画 LOD 和批量更新",
      "验证可见性节流、后台任务、取消及资源释放",
      "验证依赖闭包、迁移、导出限制报告与干净环境重建",
      "在固定硬件和规模下记录 CPU/GPU/内存指标及实际动画画面",
      "完成通用资产端到端 MCP、Studio、独立包与负责人验收，保留缺口",
    ],
  ],
] as const;

export const round08Phases: RoadmapPhase[] = definitions.map(
  ([code, title, labels]) => ({
    code,
    title,
    track: "R8",
    kind: "delivery",
    status: "completed",
    duration: "按纵向验收推进",
    outcome: title,
    gate: "通用测试资产通过无头逻辑、真实 Studio、原生 Player、MCP、保存重开与回滚验证；未执行不计完成。",
    tasks: labels.map((label, index) => ({
      id: `${code}-${String(index + 1).padStart(2, "0")}`,
      label,
      done: true,
    })),
  }),
);
export const round08Documents = [
  { title: "开发文档", file: "docs/rounds/ROUND-08-ANIMATION.md" },
  { title: "Checklist", file: "docs/rounds/ROUND-08-CHECKLIST.md" },
  { title: "工程进度说明", file: "docs/testing/ROUND-08-HUMAN-BOARD.md" },
] as const;
export const round08Risks = [
  {
    title: "恢复、根运动与事件不一致",
    level: "高",
    response: "固定 tick 与事件消费协议；连续、分段、暂停及重开分别验证。",
  },
  {
    title: "Studio 与独立 Player 动画分叉",
    level: "高",
    response: "共享采样及资源协议，固定时刻比较姿态和真实画面。",
  },
  {
    title: "重导入破坏骨骼和动画引用",
    level: "高",
    response: "稳定语义 ID、源哈希、依赖映射和原子回滚。",
  },
  {
    title: "后台动画任务拖死界面",
    level: "高",
    response:
      "导入、查询、提案与审批后台取消/过期丢弃及资源释放已验证；复杂资产响应性遵循已记录的规模与测量限制。",
  },
  {
    title: "只有面板或 MCP 名称，没有运行能力",
    level: "高",
    response: "每阶段同时提供执行、编辑、脚本/MCP和可复查证据。",
  },
] as const;
