import { nativeUiStyles } from '../../resource-validation/native-ui-styles.ts';
import {
  uiDraftText,
  uiSubtree,
  uiListLocks,
  uiListLocked,
  assignUiLayoutItem,
  type UiAuthoringDocument,
} from './native-ui-authoring-edits.ts';

/** Called only with independently native-admitted source. Components are ordinary
 * document2 source, not a second runtime node system. Catalog bindings stay out. */
export function extractUiComponent(
  document: UiAuthoringDocument,
  root: string,
): UiAuthoringDocument {
  const ids = uiSubtree(document, root),
    locked = uiListLocks(document);
  if ([...ids].some((id) => locked.has(id)))
    throw Error('组件暂不包含虚拟列表结构。');
  const nodes = structuredClone(document.nodes.filter((n) => ids.has(n.id)));
  if (nodes[0]?.layout_item?.content_height)
    throw Error(
      '内容高度依赖父容器；请导出包含父容器的组件，或先关闭内容高度并设置基准尺寸。',
    );
  nodes[0]!.parent = null;
  if (nodes[0]!.layout_item) {
    const [width, height] = nodes[0]!.layout_item.size;
    delete nodes[0]!.layout_item;
    nodes[0]!.anchors_min = [0, 0];
    nodes[0]!.anchors_max = [0, 0];
    nodes[0]!.offsets = [0, 0, width!, height!];
  }
  const styles = nativeUiStyles(document);
  const used = new Set(
    nodes.flatMap((n) => (typeof n.style === 'string' ? [n.style] : [])),
  );
  const rules = Object.fromEntries(
    [...used].map((id) => {
      if (!styles.has(id)) throw Error('组件引用了缺失皮肤。');
      return [id, structuredClone(styles.get(id)!)];
    }),
  );
  const result = {
    version: 'native-ui-document/2',
    font: structuredClone(document.font),
    ...(document.theme != null
      ? { theme: structuredClone(document.theme) }
      : {}),
    ...(used.size ? { styles: { version: 'native-ui-styles/1', rules } } : {}),
    nodes,
  };
  uiDraftText(result);
  return result;
}

export function insertUiComponent(
  target: UiAuthoringDocument,
  component: UiAuthoringDocument,
  instance: string,
  parent: string | null,
) {
  if (!/^[a-z][a-z0-9_-]{0,63}$/u.test(instance))
    throw Error(
      '实例名需以小写字母开头，仅含小写字母、数字、_、-，最多64字符。',
    );
  if (
    component.version !== 'native-ui-document/2' ||
    target.version !== component.version
  )
    throw Error('组件版本不匹配。');
  const a = target.font as Record<string, unknown>,
    b = component.font as Record<string, unknown>;
  if (
    !a ||
    !b ||
    ['face', 'missingFace', 'missingGlyph'].some((key) => a[key] !== b[key])
  )
    throw Error('组件与目标字体合同不一致，请先明确调整字体。');
  const root = component.nodes[0];
  if (
    !root ||
    root.parent !== null ||
    uiSubtree(component, root.id).size !== component.nodes.length
  )
    throw Error('组件必须只有一个完整根子树。');
  if (
    uiListLocks(component).size ||
    (parent &&
      (!target.nodes.some((n) => n.id === parent) ||
        uiListLocked(target, parent)))
  )
    throw Error('组件父节点无效，或涉及虚拟列表结构。');
  if (target.nodes.find((n) => n.id === parent)?.layout_item?.content_height)
    throw Error('内容高度文字节点必须保持叶节点，请选择其他父节点。');
  const occupied = new Set(target.nodes.map((n) => n.id));
  const names = new Map(
    component.nodes.map((n) => [n.id, `${instance}/${n.id}`]),
  );
  if ([...names.values()].some((id) => id.length > 256 || occupied.has(id)))
    throw Error('实例节点 ID 已存在或超过256字符，请更换实例名。');
  const existing = nativeUiStyles(target),
    styles = nativeUiStyles(component);
  const used = new Set(
    component.nodes.flatMap((n) =>
      typeof n.style === 'string' ? [n.style] : [],
    ),
  );
  const styleNames = new Map(
    [...used].map((id, i) => [id, `${instance}:style-${i + 1}`]),
  );
  if ([...styleNames.values()].some((id) => existing.has(id)))
    throw Error('实例皮肤 ID 已存在，请更换实例名。');
  const next = structuredClone(target);
  for (const [id, name] of styleNames) {
    if (!styles.has(id)) throw Error('组件引用了缺失皮肤。');
    existing.set(name, styles.get(id)!);
  }
  if (styleNames.size) {
    const rules = structuredClone(
      (target.styles as { rules: Record<string, unknown> } | undefined)
        ?.rules ?? {},
    );
    for (const [id, name] of styleNames)
      rules[name] = structuredClone(styles.get(id)!);
    next.styles = { version: 'native-ui-styles/1', rules };
  }
  nativeUiStyles(next);
  for (const source of component.nodes) {
    const node = structuredClone(source);
    node.id = names.get(source.id)!;
    node.parent = source.parent === null ? parent : names.get(source.parent)!;
    if (
      source.parent === null &&
      next.nodes.find((n) => n.id === parent)?.layout
    ) {
      if ([...node.anchors_min, ...node.anchors_max].some((v) => v !== 0))
        throw Error('插入容器的组件根需先设置明确固定尺寸。');
      assignUiLayoutItem(node, [
        node.offsets[2]! - node.offsets[0]!,
        node.offsets[3]! - node.offsets[1]!,
      ]);
    }
    if (typeof source.style === 'string')
      node.style = styleNames.get(source.style)!;
    next.nodes.push(node);
  }
  uiDraftText(next);
  return { document: next, selected: names.get(root.id)! };
}
