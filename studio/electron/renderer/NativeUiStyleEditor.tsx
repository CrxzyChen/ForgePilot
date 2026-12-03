import { useMemo, useState } from 'react';
import type {
  NativeUiColors,
  NativeUiStyle,
} from '../../contracts/native-ui-publication-v2.ts';
import type {
  UiAuthoringDocument,
  UiAuthoringNode,
} from './native-ui-authoring-edits.ts';
import {
  nativeUiStyles,
  createUiStyle,
  updateUiStyle,
  deleteUiStyle,
  bindUiStyle,
  uiColorHex,
  uiColorFromHex,
} from './native-ui-style-edits.ts';

type State = 'normal' | 'focused' | 'pressed' | 'disabled';
const states: Record<State, string> = {
  normal: '普通',
  focused: '聚焦',
  pressed: '按下',
  disabled: '禁用',
};
const colors: Record<keyof NativeUiColors, string> = {
  background: '背景',
  text: '文字',
  border: '边框',
};
export function NativeUiStyleEditor({
  document,
  node,
  disabled,
  onChange,
  onError,
}: {
  document: UiAuthoringDocument;
  node: UiAuthoringNode;
  disabled: boolean;
  onChange: (document: UiAuthoringDocument) => void;
  onError: (error: string) => void;
}) {
  const styles = useMemo(() => {
    try {
      return nativeUiStyles(document);
    } catch {
      return undefined;
    }
  }, [document]);
  const [selection, setSelection] = useState<{
    document: UiAuthoringDocument;
    node: string;
    id: string;
  }>();
  const selected =
    selection?.document === document && selection.node === node.id
      ? selection.id
      : typeof node.style === 'string'
        ? node.style
        : '';
  const style = styles?.get(selected);
  const [edit, setEdit] = useState<{
    document: UiAuthoringDocument;
    node: string;
    id: string;
    value: NativeUiStyle;
  }>();
  const value =
    edit?.document === document && edit.node === node.id && edit.id === selected
      ? edit.value
      : style;
  const [state, setState] = useState<State>('normal');
  const [newId, setNewId] = useState('ui:new-style');
  const color = value?.[state] ?? value?.normal;
  const override = state === 'normal' || value?.[state] != null;
  const mutate = (value: NativeUiStyle) =>
    setEdit({ document, node: node.id, id: selected, value });
  const commit = (next: () => UiAuthoringDocument) => {
    if (disabled || !styles) return;
    try {
      onChange(next());
    } catch (e) {
      onError(String(e));
    }
  };
  const setColor = (key: keyof NativeUiColors, next: readonly number[]) => {
    if (value && color)
      mutate({ ...value, [state]: { ...color, [key]: next } });
  };
  return (
    <fieldset className="native-ui-editor-skin" disabled={disabled || !styles}>
      <legend>皮肤样式</legend>
      <label>
        节点使用
        <select
          aria-label="UI 节点样式"
          value={typeof node.style === 'string' ? node.style : ''}
          onChange={(e) =>
            commit(() => bindUiStyle(document, node.id, e.target.value))
          }
        >
          <option value="">文档主题</option>
          {[...(styles?.keys() ?? [])].map((id) => (
            <option key={id} value={id}>
              {id}
            </option>
          ))}
        </select>
      </label>
      <label>
        编辑共享样式
        <select
          aria-label="UI 编辑样式"
          value={selected}
          onChange={(e) => {
            setSelection({ document, node: node.id, id: e.target.value });
            setEdit(undefined);
            onError('');
          }}
        >
          <option value="">选择样式</option>
          {[...(styles?.keys() ?? [])].map((id) => (
            <option key={id} value={id}>
              {id}
            </option>
          ))}
        </select>
      </label>
      {value && color && (
        <>
          <p>
            共享样式影响{' '}
            {document.nodes.filter((n) => n.style === selected).length}{' '}
            个节点。需要单独调整时先复制。
          </p>
          <label>
            交互状态
            <select
              aria-label="UI 样式状态"
              value={state}
              onChange={(e) => setState(e.target.value as State)}
            >
              {(Object.keys(states) as State[]).map((s) => (
                <option key={s} value={s}>
                  {states[s]}
                </option>
              ))}
            </select>
          </label>
          {state !== 'normal' && (
            <label className="native-ui-editor-check">
              <input
                type="checkbox"
                aria-label="UI 覆盖状态颜色"
                checked={override}
                onChange={(e) =>
                  mutate({
                    ...value,
                    [state]: e.target.checked
                      ? structuredClone(value.normal)
                      : null,
                  })
                }
              />
              单独设置颜色
            </label>
          )}
          {!override && <p>沿用普通状态颜色。</p>}
          <fieldset
            disabled={!override}
            className="native-ui-editor-color-fields"
          >
            {(Object.keys(colors) as (keyof NativeUiColors)[]).map((key) => (
              <label key={key}>
                {colors[key]}
                <span className="native-ui-editor-color-row">
                  <input
                    type="color"
                    aria-label={'UI 样式' + colors[key] + '颜色'}
                    value={uiColorHex(color[key])}
                    onChange={(e) =>
                      setColor(
                        key,
                        uiColorFromHex(e.target.value, color[key][3]!),
                      )
                    }
                  />
                  <input
                    type="number"
                    aria-label={'UI 样式' + colors[key] + '透明度'}
                    min={0}
                    max={1}
                    step={0.05}
                    value={Number.isFinite(color[key][3]) ? color[key][3] : ''}
                    onChange={(e) =>
                      setColor(key, [
                        ...color[key].slice(0, 3),
                        e.target.valueAsNumber,
                      ])
                    }
                  />
                </span>
              </label>
            ))}
          </fieldset>
          <label>
            边框宽度
            <input
              type="number"
              aria-label="UI 样式边框宽度"
              min={0}
              max={8}
              step={0.5}
              value={
                Number.isFinite(value.border_width) ? value.border_width : ''
              }
              onChange={(e) =>
                mutate({ ...value, border_width: e.target.valueAsNumber })
              }
            />
          </label>
          <div className="native-ui-editor-padding">
            {['上', '右', '下', '左'].map((name, i) => (
              <label key={name}>
                {name}留白
                <input
                  type="number"
                  aria-label={'UI 样式' + name + '留白'}
                  min={0}
                  max={64}
                  value={
                    Number.isFinite(value.padding[i]) ? value.padding[i] : ''
                  }
                  onChange={(e) =>
                    mutate({
                      ...value,
                      padding: value.padding.map((v, j) =>
                        i === j ? e.target.valueAsNumber : v,
                      ),
                    })
                  }
                />
              </label>
            ))}
          </div>
          <div className="native-ui-editor-actions">
            <button
              type="button"
              onClick={() =>
                commit(() => updateUiStyle(document, selected, value))
              }
            >
              应用样式修改
            </button>
            <button
              type="button"
              className="native-ui-editor-delete"
              onClick={() => commit(() => deleteUiStyle(document, selected))}
            >
              删除样式
            </button>
          </div>
        </>
      )}
      <label>
        新样式 ID
        <input
          aria-label="UI 新样式 ID"
          value={newId}
          onChange={(e) => setNewId(e.target.value)}
        />
      </label>
      <div className="native-ui-editor-actions">
        <button
          type="button"
          onClick={() => commit(() => createUiStyle(document, newId.trim()))}
        >
          创建样式
        </button>
        <button
          type="button"
          disabled={!style}
          onClick={() =>
            commit(() => createUiStyle(document, newId.trim(), selected))
          }
        >
          复制样式
        </button>
      </div>
    </fieldset>
  );
}
