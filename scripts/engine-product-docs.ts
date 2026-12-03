import { enginePlan } from "../lib/engine-product.ts";

export function renderEngineChecklist() {
  const view = enginePlan.checklistView;
  const lines = [
    "# 引擎当前工作 Checklist",
    "",
    `计划：\`${enginePlan.identity}\`。更新：${view.updatedAt}。`,
    "",
    "由 ENGINE-PLAN.json 的 checklistView 生成；只列仍需执行的工作。完成后移出清单，不追加逐轮日志、历史检查点或重复验收树。",
    "",
    "[建设总纲](ENGINE-DEVELOPMENT.md) · [目标架构](ENGINE-MAINLINE-ARCHITECTURE.md) · [实现规格](ENGINE-IMPLEMENTATION.md) · [当前基线](ENGINE-BASELINE.md) · [机器计划](ENGINE-PLAN.json)",
    "",
    `当前交付：${enginePlan.currentDelivery.id}；框架性能归属：${enginePlan.architectureRevision.performanceTask ?? enginePlan.architectureRevision.currentTask}。以下为剩余工作，不改变原验收状态。`,
    "",
  ];
  for (const section of view.sections) {
    lines.push(`## ${section.title}`, "", section.scope, "");
    for (const item of section.items) {
      lines.push(
        `- [ ] **${item.id} ${item.title}**：${item.action}${item.related.length ? `（合并：${item.related.join("、")}）` : ""}`,
        "",
      );
    }
  }
  lines.push(
    "## 执行约束",
    "",
    "每次只验证改动涉及的普通 Studio／Player 路径；保持画质、预算、版本校验与失败处理，迁移后删除旧路径。稳定 60Hz、物理输入、设备和长时资格仍未通过。",
    "",
    "已完成的框架迁移、素材与建模、昼夜天气、UI 编辑及逐轮优化不再保留勾选项。原合同、失败和证据按来源留在机器计划与原文件中；移出清单不表示未验收项通过，也不要求重做已完成工作。",
    "",
  );
  return lines.join("\n");
}
