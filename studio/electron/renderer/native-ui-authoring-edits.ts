/** Pure draft edits, called only after the original source passed native admission.
 * Native layout and catalog admission still validate the resulting source. */
export type UiContainerSettings = {
  direction: 'row' | 'column';
  gap: number;
  padding: number[];
  align: 'start' | 'center' | 'end' | 'stretch';
};
export type UiViewportRule = UiContainerSettings & { min_width: number };
export type UiAuthoringNode = {
  id: string;
  parent: string | null;
  kind: string;
  text: string;
  visible: boolean;
  enabled: boolean;
  anchors_min: number[];
  anchors_max: number[];
  offsets: number[];
  fixed_list: unknown;
  layout?: UiContainerSettings & {
    version: 'native-ui-container/1';
    responsive?: { version: 'native-ui-responsive/1'; rules: UiViewportRule[] };
  };
  layout_item?: {
    version: 'native-ui-layout-item/1';
    size: number[];
    grow: number;
    content_height?: { version: 'native-ui-content-height/1' };
  };
  [key: string]: unknown;
};
export type UiAuthoringDocument = {
  nodes: UiAuthoringNode[];
  [key: string]: unknown;
};

export function assignUiLayoutItem(
  node: UiAuthoringNode,
  size: readonly number[],
  grow = 0,
) {
  if (
    size.length !== 2 ||
    size.some((v) => !Number.isFinite(v) || v < 0 || v > 1e6) ||
    !Number.isFinite(grow) ||
    grow < 0 ||
    grow > 100
  )
    throw Error('容器子项尺寸范围为 0–1000000，伸展权重为 0–100。');
  node.layout_item = {
    version: 'native-ui-layout-item/1',
    size: [...size],
    grow,
    ...(node.layout_item?.content_height
      ? { content_height: { ...node.layout_item.content_height } }
      : {}),
  };
  node.anchors_min = [0, 0];
  node.anchors_max = [0, 0];
  node.offsets = [0, 0, 0, 0];
}

export function uiListLocks(document: UiAuthoringDocument): Set<string> {
  const locked = new Set<string>();
  for (const node of document.nodes)
    if (node.fixed_list || (node.parent && locked.has(node.parent)))
      locked.add(node.id);
  return locked;
}

export function uiSubtree(
  document: UiAuthoringDocument,
  id: string,
): Set<string> {
  if (!document.nodes.some((n) => n.id === id)) throw Error('节点不存在。');
  const ids = new Set([id]);
  for (const node of document.nodes)
    if (node.parent && ids.has(node.parent)) ids.add(node.id);
  return ids;
}
export function uiListLocked(
  document: UiAuthoringDocument,
  id: string,
): boolean {
  const nodes = new Map(document.nodes.map((n) => [n.id, n]));
  let node = nodes.get(id);
  const visited = new Set<string>();
  while (node) {
    if (node.fixed_list || visited.has(node.id)) return true;
    visited.add(node.id);
    node = node.parent ? nodes.get(node.parent) : undefined;
  }
  return false;
}
function idAvailable(document: UiAuthoringDocument, id: string) {
  if (
    !/^[a-zA-Z][a-zA-Z0-9_.:/-]*$/u.test(id) ||
    id.length > 256 ||
    document.nodes.some((n) => n.id === id)
  )
    throw Error(
      '节点 ID 需唯一，以字母开头，仅含字母、数字及 _ . : / -，最多 256 字节。',
    );
}
export function uiDraftText(document: UiAuthoringDocument): string {
  if (document.nodes.length > 4096) throw Error('节点数量超过 4096。');
  const value = JSON.stringify(document, null, 2) + '\n';
  if (new TextEncoder().encode(value).byteLength > 4194304)
    throw Error('文档超过 4 MiB。');
  return value;
}
export function addUiNode(
  document: UiAuthoringDocument,
  id: string,
  kind: 'panel' | 'label' | 'button',
  parent: string | null,
): UiAuthoringDocument {
  idAvailable(document, id);
  if (
    parent &&
    (!document.nodes.some((n) => n.id === parent) ||
      uiListLocked(document, parent))
  )
    throw Error('此处暂不编辑虚拟列表结构，请选择普通父节点。');
  if (document.nodes.find((n) => n.id === parent)?.layout_item?.content_height)
    throw Error('内容高度文字节点必须保持叶节点，请选择其他父节点。');
  const next = structuredClone(document);
  next.nodes.push({
    id,
    parent,
    kind,
    text: kind === 'panel' ? '' : kind === 'button' ? '按钮' : '文本',
    anchors_min: [0, 0],
    anchors_max: [0, 0],
    offsets: kind === 'panel' ? [16, 16, 336, 196] : [24, 24, 184, 60],
    visible: true,
    enabled: true,
    clip_children: false,
    text_style: kind === 'panel' ? null : { size: 20, align: 'left' },
    image: null,
    fixed_list: null,
  });
  if (next.nodes.find((n) => n.id === parent)?.layout)
    assignUiLayoutItem(
      next.nodes.at(-1)!,
      kind === 'panel' ? [320, 180] : [160, 36],
    );
  uiDraftText(next);
  return next;
}
export function copyUiSubtree(
  document: UiAuthoringDocument,
  id: string,
): { document: UiAuthoringDocument; selected: string } {
  const ids = uiSubtree(document, id),
    occupied = new Set(document.nodes.map((n) => n.id)),
    renames = new Map<string, string>();
  const locked = uiListLocks(document);
  if ([...ids].some((key) => locked.has(key)))
    throw Error('此处暂不复制虚拟列表结构。');
  if (document.nodes.length + ids.size > 4096)
    throw Error('节点数量超过 4096。');
  for (const key of ids) {
    let suffix = 1,
      candidate = key + '-copy';
    while (occupied.has(candidate)) candidate = key + '-copy-' + ++suffix;
    if (new TextEncoder().encode(candidate).byteLength > 256)
      throw Error('复制后的节点 ID 超过容量。');
    renames.set(key, candidate);
    occupied.add(candidate);
  }
  const next = structuredClone(document);
  for (const node of document.nodes.filter((n) => ids.has(n.id))) {
    const copy = structuredClone(node);
    copy.id = renames.get(node.id)!;
    copy.parent =
      node.parent && renames.has(node.parent)
        ? renames.get(node.parent)!
        : node.parent;
    if (node.id === id && !copy.layout_item)
      copy.offsets = copy.offsets.map((n) => n + 12);
    if (copy.offsets.some((v) => Math.abs(v) > 1e9))
      throw Error('复制后的节点超过坐标容量。');
    next.nodes.push(copy);
  }
  uiDraftText(next);
  return { document: next, selected: renames.get(id)! };
}
export function deleteUiSubtree(
  document: UiAuthoringDocument,
  id: string,
  protectedNodes: readonly string[],
): UiAuthoringDocument {
  const ids = uiSubtree(document, id);
  const bound = protectedNodes.find((key) => ids.has(key));
  if (bound)
    throw Error(`节点 ${bound} 被项目绑定引用；请先在项目目录中显式修改绑定。`);
  const locked = uiListLocks(document);
  if ([...ids].some((key) => locked.has(key)))
    throw Error('此处暂不删除虚拟列表结构。');
  const next = structuredClone(document);
  next.nodes = next.nodes.filter((n) => !ids.has(n.id));
  uiDraftText(next);
  return next;
}
export function moveUiNode(
  document: UiAuthoringDocument,
  id: string,
  dx: number,
  dy: number,
): UiAuthoringDocument {
  if (uiListLocked(document, id))
    throw Error('虚拟列表行由原生布局定位，不能直接移动。');
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) throw Error('位移无效。');
  const next = structuredClone(document),
    node = next.nodes.find((n) => n.id === id);
  if (!node) throw Error('节点不存在。');
  if (node.layout_item)
    throw Error('位置由父容器管理，请调整基准尺寸、伸展或父容器布局。');
  node.offsets = node.offsets.map((v, i) => v + (i % 2 ? dy : dx));
  if (node.offsets.some((v) => !Number.isFinite(v) || Math.abs(v) > 1e9))
    throw Error('位移超过坐标容量。');
  uiDraftText(next);
  return next;
}
