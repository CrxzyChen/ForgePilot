import { useMemo, useState } from 'react';
import type { NativeUiTheme } from '../../contracts/native-ui-publication-v2.ts';
import type { UiAuthoringDocument } from './native-ui-authoring-edits.ts';
import { uiSourceTheme, setUiTheme } from './native-ui-theme-edits.ts';
import { uiColorHex, uiColorFromHex } from './native-ui-style-edits.ts';

const fields = {
  panel: '面板',
  button: '按钮',
  focused: '聚焦',
  text: '文字',
} as const;
export function NativeUiThemeEditor({
  document,
  resolved,
  disabled,
  onChange,
  onError,
}: {
  document: UiAuthoringDocument;
  resolved: NativeUiTheme | undefined;
  disabled: boolean;
  onChange: (document: UiAuthoringDocument) => void;
  onError: (error: string) => void;
}) {
  const sourceTheme = useMemo(() => {
    try {
      return uiSourceTheme(document, resolved);
    } catch {
      return undefined;
    }
  }, [document, resolved]);
  const [edit, setEdit] = useState<{
    document: UiAuthoringDocument;
    value: NativeUiTheme;
  }>();
  const value = edit?.document === document ? edit.value : sourceTheme;
  const mutate = (key: keyof typeof fields, color: readonly number[]) => {
    if (value) setEdit({ document, value: { ...value, [key]: color } });
  };
  const commit = (value: NativeUiTheme | undefined) => {
    if (disabled || !sourceTheme) return;
    try {
      onChange(setUiTheme(document, value));
      setEdit(undefined);
    } catch (e) {
      onError(String(e));
    }
  };
  return (
    <fieldset className="native-ui-editor-theme" disabled={disabled || !value}>
      <legend>文档主题</legend>
      <p>
        {document.theme == null ? '使用引擎默认主题。' : '使用文档主题。'}影响{' '}
        {document.nodes.filter((n) => n.style == null).length}{' '}
        个未指定皮肤的节点；显式皮肤保持自身颜色。
      </p>
      {value &&
        (Object.keys(fields) as (keyof typeof fields)[]).map((key) => (
          <label key={key}>
            {fields[key]}
            <span className="native-ui-editor-color-row">
              <input
                type="color"
                aria-label={'UI 主题' + fields[key] + '颜色'}
                value={uiColorHex(value[key])}
                onChange={(e) => {
                  try {
                    mutate(key, uiColorFromHex(e.target.value, value[key][3]!));
                  } catch (error) {
                    onError(String(error));
                  }
                }}
              />
              <input
                type="number"
                aria-label={'UI 主题' + fields[key] + '透明度'}
                min={0}
                max={1}
                step={0.05}
                value={Number.isFinite(value[key][3]) ? value[key][3] : ''}
                onChange={(e) =>
                  mutate(key, [
                    ...value[key].slice(0, 3),
                    e.target.valueAsNumber,
                  ])
                }
              />
            </span>
          </label>
        ))}
      <div className="native-ui-editor-actions">
        <button onClick={() => commit(value)}>应用文档主题</button>
        <button
          disabled={document.theme == null}
          onClick={() => commit(undefined)}
        >
          恢复引擎主题
        </button>
      </div>
    </fieldset>
  );
}
