import { useState } from 'react';
import {
  uiListLocked,
  type UiAuthoringDocument,
  type UiAuthoringNode,
} from './native-ui-authoring-edits.ts';
import {
  editUiContainer,
  editUiLayoutItem,
  canMeasureUiHeight,
  editUiViewportRule,
  type UiLayoutBounds,
} from './native-ui-layout-edits.ts';
const defaults = (node: UiAuthoringNode, variant: number | null) => {
  const rule =
      variant === null ? undefined : node.layout?.responsive?.rules[variant],
    layout = rule ?? node.layout;
  return {
    mode: layout?.direction ?? 'free',
    gap: String(layout?.gap ?? 8),
    padding: (layout?.padding ?? [8, 8, 8, 8]).join(', '),
    align: layout?.align ?? 'stretch',
    minWidth: String(
      rule?.min_width ??
        (node.layout?.responsive?.rules.at(-1)?.min_width ?? 480) + 320,
    ),
    size: node.layout_item?.size.join(', ') ?? '',
    grow: String(node.layout_item?.grow ?? 0),
    heightMode: node.layout_item?.content_height ? 'content' : 'fixed',
  };
};
export function NativeUiLayoutEditor({
  document,
  node,
  bounds,
  disabled,
  onChange,
  onError,
}: {
  document: UiAuthoringDocument;
  node: UiAuthoringNode;
  bounds: UiLayoutBounds;
  disabled: boolean;
  onChange: (document: UiAuthoringDocument) => void;
  onError: (message: string) => void;
}) {
  const [selection, setSelection] = useState<{
    id: string;
    index: number | null;
  }>();
  const variant =
    selection?.id === node.id &&
    selection.index !== null &&
    node.layout?.responsive?.rules[selection.index]
      ? selection.index
      : null;
  const [edit, setEdit] = useState<{
    node: UiAuthoringNode;
    fields: ReturnType<typeof defaults>;
  }>();
  const fields = edit?.node === node ? edit.fields : defaults(node, variant);
  const set = (key: keyof typeof fields, value: string) =>
    setEdit({ node, fields: { ...fields, [key]: value } });
  const number = (value: string) => {
    if (!value.trim() || !Number.isFinite(Number(value)))
      throw Error('请输入有限数值。');
    return Number(value);
  };
  const apply = (item: boolean) => {
    if (disabled) return;
    try {
      onChange(
        item
          ? editUiLayoutItem(
              document,
              node.id,
              fields.size.split(',').map(number),
              number(fields.grow),
              fields.heightMode === 'content',
            )
          : variant !== null
            ? editUiViewportRule(
                document,
                node.id,
                variant,
                {
                  min_width: number(fields.minWidth),
                  direction: fields.mode as 'row' | 'column',
                  gap: number(fields.gap),
                  padding: fields.padding.split(',').map(number),
                  align: fields.align,
                },
                bounds,
              )
            : editUiContainer(
                document,
                node.id,
                fields.mode === 'free'
                  ? undefined
                  : {
                      version: 'native-ui-container/1',
                      direction: fields.mode as 'row' | 'column',
                      gap: number(fields.gap),
                      padding: fields.padding.split(',').map(number),
                      align: fields.align as NonNullable<
                        UiAuthoringNode['layout']
                      >['align'],
                      ...(node.layout?.responsive
                        ? { responsive: node.layout.responsive }
                        : {}),
                    },
                bounds,
              ),
      );
      setEdit(undefined);
    } catch (e) {
      onError(String(e));
    }
  };
  const changeRule = (remove: boolean) => {
    if (disabled || !node.layout) return;
    try {
      const index = remove
        ? variant
        : (node.layout.responsive?.rules.length ?? 0);
      if (index === null) return;
      onChange(
        editUiViewportRule(
          document,
          node.id,
          index,
          remove
            ? undefined
            : {
                min_width: number(fields.minWidth),
                direction: node.layout.direction,
                gap: node.layout.gap,
                padding: node.layout.padding,
                align: node.layout.align,
              },
          bounds,
        ),
      );
      setSelection({ id: node.id, index: remove ? null : index });
      setEdit(undefined);
    } catch (e) {
      onError(String(e));
    }
  };
  const container = node.kind === 'panel' && !uiListLocked(document, node.id);
  if (!container && !node.layout_item) return null;
  return (
    <fieldset disabled={disabled}>
      <legend>布局与尺寸</legend>
      {node.layout_item && (
        <>
          <p>位置由父容器管理。基准尺寸不随伸展改写，空间不足时裁剪。</p>
          <label>
            基准宽, 高
            <input
              aria-label="UI 布局基准尺寸"
              value={fields.size}
              onChange={(e) => set('size', e.target.value)}
            />
          </label>
          <label>
            高度来源
            <select
              aria-label="UI 子项高度来源"
              value={fields.heightMode}
              onChange={(e) => set('heightMode', e.target.value)}
            >
              <option value="fixed">基准高度</option>
              <option
                value="content"
                disabled={!canMeasureUiHeight(document, node)}
              >
                文字内容（基准为最小高度）
              </option>
            </select>
          </label>
          {!canMeasureUiHeight(document, node) && (
            <p>
              文字内容高度需开启文字排版；仅支持文字叶节点，所有视口分支都不能选择横向填满高度。
            </p>
          )}
          <label>
            主轴伸展权重
            <input
              aria-label="UI 布局伸展"
              type="number"
              min={0}
              max={100}
              step="any"
              value={fields.grow}
              onChange={(e) => set('grow', e.target.value)}
            />
          </label>
          <button onClick={() => apply(true)}>应用子项尺寸</button>
        </>
      )}
      {container && (
        <>
          {node.layout && (
            <>
              <label>
                编辑布局分支
                <select
                  aria-label="UI 布局分支"
                  value={variant === null ? 'base' : String(variant)}
                  onChange={(e) => {
                    setSelection({
                      id: node.id,
                      index:
                        e.target.value === 'base'
                          ? null
                          : Number(e.target.value),
                    });
                    setEdit(undefined);
                  }}
                >
                  <option value="base">基础布局</option>
                  {node.layout.responsive?.rules.map((r, i) => (
                    <option key={i} value={i}>
                      视口 ≥ {r.min_width}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                最小视口宽度
                <input
                  aria-label="UI 断点最小宽度"
                  type="number"
                  min={0}
                  max={1000000}
                  step="any"
                  value={fields.minWidth}
                  onChange={(e) => set('minWidth', e.target.value)}
                />
              </label>
              {variant === null ? (
                <button
                  disabled={(node.layout.responsive?.rules.length ?? 0) >= 8}
                  onClick={() => changeRule(false)}
                >
                  新增视口规则
                </button>
              ) : (
                <button onClick={() => changeRule(true)}>删除当前规则</button>
              )}
              <p>按整个游戏视口的逻辑宽度选择。编辑分支不会切换预览尺寸。</p>
            </>
          )}
          <label>
            子节点排列
            <select
              aria-label="UI 容器方向"
              value={fields.mode}
              onChange={(e) => set('mode', e.target.value)}
            >
              {variant === null && <option value="free">自由锚点</option>}
              <option value="row">横向排列</option>
              <option value="column">纵向排列</option>
            </select>
          </label>
          {fields.mode !== 'free' && (
            <>
              <label>
                间距
                <input
                  aria-label="UI 容器间距"
                  type="number"
                  min={0}
                  max={4096}
                  step="any"
                  value={fields.gap}
                  onChange={(e) => set('gap', e.target.value)}
                />
              </label>
              <label>
                内边距 上, 右, 下, 左
                <input
                  aria-label="UI 容器内边距"
                  value={fields.padding}
                  onChange={(e) => set('padding', e.target.value)}
                />
              </label>
              <label>
                交叉轴对齐
                <select
                  aria-label="UI 容器对齐"
                  value={fields.align}
                  onChange={(e) => set('align', e.target.value)}
                >
                  <option value="start">起点</option>
                  <option value="center">居中</option>
                  <option value="end">末端</option>
                  <option value="stretch">填满</option>
                </select>
              </label>
            </>
          )}
          <p>
            切换自由与容器布局会捕获当前原生尺寸；可撤销。隐藏节点保留占位。
          </p>
          <button onClick={() => apply(false)}>应用容器布局</button>
        </>
      )}
    </fieldset>
  );
}
