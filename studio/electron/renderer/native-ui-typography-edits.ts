import type { UiAuthoringNode } from './native-ui-authoring-edits.ts';
import { copyNativeUiTextFlow } from '../../resource-validation/native-ui-publication-v2.ts';

export function uiTextFlowFields(node: UiAuthoringNode) {
  const style = node.text_style as { flow?: unknown } | null;
  const flow =
    style && Object.hasOwn(style, 'flow')
      ? copyNativeUiTextFlow(style.flow)
      : undefined;
  return {
    textWrap: flow?.wrap ?? 'legacy',
    textOverflow: flow?.overflow ?? 'clip',
    textMaxLines: String(flow?.max_lines ?? 8),
  };
}

export function editUiTextFlow(
  node: UiAuthoringNode,
  wrap: string,
  overflow: string,
  maxLines: string,
): UiAuthoringNode {
  if (!['label', 'button'].includes(node.kind))
    throw Error('此节点不支持文字排版。');
  const style = { ...(node.text_style as Record<string, unknown>) };
  if (wrap === 'legacy') {
    if (node.layout_item?.content_height)
      throw Error('请先关闭内容高度，再关闭文字排版。');
    delete style.flow;
  } else {
    if (!maxLines.trim()) throw Error('最大行数必须为 1 至 256 之间的整数。');
    style.flow = copyNativeUiTextFlow({
      version: 'native-ui-text-flow/1',
      wrap,
      overflow,
      max_lines: Number(maxLines),
    });
  }
  return { ...node, text_style: style };
}

export function uiTypographyFields(node: UiAuthoringNode) {
  const style = node.text_style as { size?: unknown; align?: unknown } | null;
  return {
    textSize: typeof style?.size === 'number' ? String(style.size) : '',
    textAlign: typeof style?.align === 'string' ? style.align : '',
  };
}

/** Existing document2 typography only. Native admission remains authoritative. */
export function editUiTypography(
  node: UiAuthoringNode,
  text: string,
  size: string,
  align: string,
): UiAuthoringNode {
  if (!['label', 'button'].includes(node.kind))
    throw Error('此节点不支持文字排版。');
  const value = Number(size);
  if (!size.trim() || !Number.isFinite(value) || value < 8 || value > 96)
    throw Error('字号必须为 8 至 96 之间的有效数值。');
  if (!['left', 'center', 'right'].includes(align))
    throw Error('请选择有效的文字对齐方式。');
  if (/\p{Cs}/u.test(text) || new TextEncoder().encode(text).length > 65536)
    throw Error('文字含无效字符或超过单节点 65536 字节限制。');
  const style = node.text_style as Record<string, unknown>;
  const flow = Object.hasOwn(style, 'flow')
    ? { flow: copyNativeUiTextFlow(style.flow) }
    : {};
  return { ...node, text, text_style: { size: value, align, ...flow } };
}
