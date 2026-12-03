import {
  assignUiLayoutItem,
  uiDraftText,
  uiListLocked,
  type UiAuthoringDocument,
  type UiAuthoringNode,
  type UiContainerSettings,
  type UiViewportRule,
} from './native-ui-authoring-edits.ts';
export type UiLayoutRect = {
  x: number;
  y: number;
  width: number;
  height: number;
};
export type UiLayoutBounds = ReadonlyMap<string, UiLayoutRect>;
const contentCompatible = (layout: UiContainerSettings) =>
  layout.direction === 'column' || layout.align !== 'stretch';
const allLayouts = (layout: NonNullable<UiAuthoringNode['layout']>) => [
  layout,
  ...(layout.responsive?.rules ?? []),
];
const validSettings = (layout: UiContainerSettings) =>
  ['row', 'column'].includes(layout.direction) &&
  ['start', 'center', 'end', 'stretch'].includes(layout.align) &&
  layout.padding.length === 4 &&
  [...layout.padding, layout.gap].every(
    (v) => Number.isFinite(v) && v >= 0 && v <= 4096,
  );
export function canMeasureUiHeight(
  document: UiAuthoringDocument,
  node: UiAuthoringNode,
) {
  const parent = document.nodes.find((n) => n.id === node.parent)?.layout;
  return (
    !!node.layout_item &&
    ['label', 'button'].includes(node.kind) &&
    !!(node.text_style as { flow?: unknown } | null)?.flow &&
    !!parent &&
    allLayouts(parent).every(contentCompatible) &&
    !document.nodes.some((n) => n.parent === node.id)
  );
}
export function editUiContainer(
  document: UiAuthoringDocument,
  id: string,
  value: UiAuthoringNode['layout'],
  bounds: UiLayoutBounds,
): UiAuthoringDocument {
  const next = structuredClone(document),
    node = next.nodes.find((n) => n.id === id);
  if (!node || node.kind !== 'panel' || uiListLocked(document, id))
    throw Error('只有普通面板可配置行列容器。');
  if (value) {
    if (
      value.version !== 'native-ui-container/1' ||
      !allLayouts(value).every(validSettings)
    )
      throw Error('布局间距与内边距范围为 0–4096。');
    if (value.responsive) {
      const { version, rules } = value.responsive;
      if (
        version !== 'native-ui-responsive/1' ||
        !rules.length ||
        rules.length > 8 ||
        rules.some(
          (r, i) =>
            !Number.isFinite(r.min_width) ||
            r.min_width <= (rules[i - 1]?.min_width ?? 0) ||
            r.min_width > 1e6,
        )
      )
        throw Error(
          '视口规则限 1–8 条，最小宽度须严格递增且在 0–1000000 范围内。',
        );
    }
  }
  const children = next.nodes.filter((n) => n.parent === id);
  if (
    value &&
    !allLayouts(value).every(contentCompatible) &&
    children.some((n) => n.layout_item?.content_height)
  )
    throw Error('请先关闭子节点的内容高度，再切换横向填满布局。');
  if (Boolean(value) !== Boolean(node.layout)) {
    const parent = bounds.get(id);
    if (!parent) throw Error('缺少当前原生矩形，请重新预览。');
    for (const child of children) {
      const rect = bounds.get(child.id);
      if (!rect) throw Error(`缺少 ${child.id} 的原生矩形，请先使节点可预览。`);
      if (value) assignUiLayoutItem(child, [rect.width, rect.height]);
      else {
        delete child.layout_item;
        child.anchors_min = [0, 0];
        child.anchors_max = [0, 0];
        child.offsets = [
          rect.x - parent.x,
          rect.y - parent.y,
          rect.x - parent.x + rect.width,
          rect.y - parent.y + rect.height,
        ];
        if (child.offsets.some((v) => !Number.isFinite(v) || Math.abs(v) > 1e9))
          throw Error('固化坐标超过容量。');
      }
    }
  }
  if (value) {
    node.layout = structuredClone(value);
    node.clip_children = true;
  } else delete node.layout;
  uiDraftText(next);
  return next;
}
export function editUiLayoutItem(
  document: UiAuthoringDocument,
  id: string,
  size: readonly number[],
  grow: number,
  contentHeight?: boolean,
) {
  const next = structuredClone(document),
    node = next.nodes.find((n) => n.id === id);
  if (
    !node?.layout_item ||
    !next.nodes.find((n) => n.id === node.parent)?.layout
  )
    throw Error('节点不受容器管理。');
  assignUiLayoutItem(node, size, grow);
  const selected = contentHeight ?? !!node.layout_item?.content_height;
  if (selected && !canMeasureUiHeight(next, node))
    throw Error(
      '内容高度需要已开启文字排版的叶节点，纵向可用，横向不能同时填满高度。',
    );
  if (selected)
    node.layout_item!.content_height = {
      version: 'native-ui-content-height/1',
    };
  else delete node.layout_item!.content_height;
  uiDraftText(next);
  return next;
}

/** A rule is source data. Native admission alone selects/executes it. */
export function editUiViewportRule(
  document: UiAuthoringDocument,
  id: string,
  index: number,
  rule: UiViewportRule | undefined,
  bounds: UiLayoutBounds,
) {
  const node = document.nodes.find((n) => n.id === id);
  if (!node?.layout) throw Error('请先选择容器布局。');
  const layout = structuredClone(node.layout),
    rules = layout.responsive?.rules ?? [];
  if (
    !Number.isSafeInteger(index) ||
    index < 0 ||
    index > rules.length ||
    (!rule && index === rules.length)
  )
    throw Error('视口规则已变更，请重新选择。');
  if (rule) {
    if (index === rules.length) rules.push(structuredClone(rule));
    else rules[index] = structuredClone(rule);
  } else rules.splice(index, 1);
  if (rules.length)
    layout.responsive = { version: 'native-ui-responsive/1', rules };
  else delete layout.responsive;
  return editUiContainer(document, id, layout, bounds);
}
