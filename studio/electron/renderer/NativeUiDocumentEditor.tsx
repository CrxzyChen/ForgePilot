import { useEffect, useMemo, useRef, useState } from 'react';
import type { NativeUiAuthoringView } from '../../contracts/native-ui-authoring.ts';
import {
  addUiNode,
  copyUiSubtree,
  deleteUiSubtree,
  moveUiNode,
  uiDraftText,
  uiListLocked,
  uiListLocks,
  type UiAuthoringNode as Node,
  type UiAuthoringDocument as Draft,
} from './native-ui-authoring-edits.ts';
import { NativeUiViewV2 } from './native-ui-view-v2.ts';
import { NativeUiStyleEditor } from './NativeUiStyleEditor.tsx';
import { NativeUiComponentEditor } from './NativeUiComponentEditor.tsx';
import { NativeUiThemeEditor } from './NativeUiThemeEditor.tsx';
import { NativeUiLayoutEditor } from './NativeUiLayoutEditor.tsx';
import type { UiLayoutBounds } from './native-ui-layout-edits.ts';
import {
  uiTypographyFields,
  editUiTypography,
  editUiTextFlow,
  uiTextFlowFields,
} from './native-ui-typography-edits.ts';
import type { NativeUiTheme } from '../../contracts/native-ui-publication-v2.ts';
import './native-ui-surface.css';
import './native-ui-document-editor.css';

type Drag = {
  pointer: number;
  id: string;
  source: string;
  baseHash: string;
  size: string;
  x: number;
  y: number;
  dx: number;
  dy: number;
  left: number;
  top: number;
  width: number;
  height: number;
};
type Fields = {
  text: string;
  textSize: string;
  textAlign: string;
  textWrap: string;
  textOverflow: string;
  textMaxLines: string;
  anchorsMin: string;
  anchorsMax: string;
  offsets: string;
  visible: boolean;
  enabled: boolean;
};
const fieldsOf = (node: Node): Fields => ({
  ...uiTypographyFields(node),
  ...uiTextFlowFields(node),
  text: node.text,
  anchorsMin: node.anchors_min.join(', '),
  anchorsMax: node.anchors_max.join(', '),
  offsets: node.offsets.join(', '),
  visible: node.visible,
  enabled: node.enabled,
});

/** Source buffers remain authoritative. This inspector only stages edits; the
 * installed native UI owns preview geometry, resources and interaction. */
export function NativeUiDocumentEditor({
  projectRoot,
  path,
  source,
  baseHash,
  disabled,
  onChange,
  onError,
  onHistory,
  componentFiles,
  onCreateComponent,
  onOpenSource,
}: {
  projectRoot: string;
  path: string;
  source: string;
  baseHash: string;
  disabled: boolean;
  onChange: (value: string) => void;
  onError: (message: string) => void;
  onHistory: (command: 'undo' | 'redo') => void;
  componentFiles: readonly string[];
  onCreateComponent: (path: string, source: string) => Promise<void>;
  onOpenSource: (path: string) => void;
}) {
  const [selected, setSelected] = useState('');
  const [edit, setEdit] = useState<{ node: Node; fields: Fields }>();
  const [size, setSize] = useState('960x540');
  const [request, setRequest] = useState<{
    source: string;
    baseHash: string;
    size: string;
    nonce: number;
  }>();
  const [accepted, setAccepted] = useState('');
  const [token, setToken] = useState('');
  const [theme, setTheme] = useState<NativeUiTheme>();
  const [bounds, setBounds] = useState<UiLayoutBounds>(new Map());
  const [status, setStatus] = useState('选择节点，预览后编辑');
  const [error, setError] = useState('');
  const [fieldError, setFieldError] = useState('');
  const [busy, setBusy] = useState(false);
  const [protectedNodes, setProtectedNodes] = useState<readonly string[]>([]);
  const [resources, setResources] = useState<NativeUiAuthoringView>();
  const [selectMode, setSelectMode] = useState(true);
  const [drag, setDrag] = useState<Drag>();
  const [newId, setNewId] = useState('new-node');
  const [newKind, setNewKind] = useState<'panel' | 'label' | 'button'>('label');
  const [newParent, setNewParent] = useState('');
  const canvas = useRef<HTMLDivElement>(null);
  const report = useRef(onError);
  useEffect(() => {
    report.current = onError;
  }, [onError]);
  const document = useMemo(() => {
    try {
      const d = JSON.parse(source) as Draft;
      if (
        d.version !== 'native-ui-document/2' ||
        !Array.isArray(d.nodes) ||
        d.nodes.length > 4096
      )
        return;
      if (
        d.nodes.some(
          (n) =>
            !n ||
            typeof n.id !== 'string' ||
            typeof n.kind !== 'string' ||
            typeof n.text !== 'string' ||
            typeof n.visible !== 'boolean' ||
            typeof n.enabled !== 'boolean' ||
            ![n.anchors_min, n.anchors_max, n.offsets].every(
              (v) => Array.isArray(v) && v.every((x) => typeof x === 'number'),
            ),
        ) ||
        new Set(d.nodes.map((n) => n.id)).size !== d.nodes.length
      )
        return;
      return d;
    } catch {
      return;
    }
  }, [source]);
  const node =
    document?.nodes.find((n) => n.id === selected) ?? document?.nodes[0];
  const lockedNodes = useMemo(
    () => (document ? uiListLocks(document) : new Set<string>()),
    [document],
  );
  const fields = useMemo(() => {
    if (edit?.node === node) return edit?.fields;
    try {
      return node ? fieldsOf(node) : undefined;
    } catch {
      return undefined;
    }
  }, [node, edit]);
  const setFields = (value: Fields) => {
    if (node) {
      setEdit({ node, fields: value });
      setFieldError('');
    }
  };
  const current =
    accepted === source &&
    request?.size === size &&
    request?.baseHash === baseHash &&
    !error;
  useEffect(() => {
    if (!request || !canvas.current) return;
    let disposed = false;
    let view: NativeUiViewV2 | undefined;
    let opening = true;
    const api = window.aiGameStudio.workspace;
    const execute = (command: string, input: Record<string, unknown>) =>
      api.nativeUi(projectRoot, command, input);
    const failed = (reason: unknown) => {
      if (disposed) return;
      const message = String(reason);
      setError(message);
      setStatus('预览失败');
      report.current(message);
    };
    const viewport = request.size.split('x').map(Number) as [number, number];
    const element = canvas.current;
    void (async () => {
      const reply = await execute('authoring.ui.open', {
        source: path,
        draft: request.source,
        baseHash: request.baseHash,
        viewport,
      });
      opening = false;
      if (!reply.ok) throw Error(reply.error.message);
      const summary = reply.value as NativeUiAuthoringView;
      if (disposed) {
        await execute('authoring.ui.close', { token: summary.token });
        return;
      }
      view = new NativeUiViewV2(
        element,
        projectRoot,
        summary,
        {
          linearPreview: true,
          deliver: (_event, result) => {
            if (!disposed && result.routed.activated) {
              setSelected(result.routed.activated);
              setStatus(`已激活：${result.routed.activated}`);
            }
          },
          resetGameInput: () => {},
          failed,
        },
        {
          ...api,
          nativeUi: (root, command, input) =>
            api.nativeUi(
              root,
              command.replace(/^runtime\.ui\./u, 'authoring.ui.'),
              input,
            ),
        },
      );
      await view.start();
      if (disposed) {
        await view.dispose();
        return;
      }
      setAccepted(request.source);
      setToken(summary.token);
      setTheme(view.theme);
      setBounds(view.sourceBounds());
      setProtectedNodes(summary.protectedNodes);
      setResources(summary);
      setStatus('原生预览已就绪');
    })()
      .catch(failed)
      .finally(() => {
        if (!disposed) setBusy(false);
      });
    return () => {
      disposed = true;
      if (opening)
        void execute('authoring.ui.cancel', {}).catch((reason) =>
          report.current(String(reason)),
        );
      void view?.dispose().catch((reason) => report.current(String(reason)));
    };
  }, [request, projectRoot, path]);
  useEffect(() => {
    for (const element of canvas.current?.querySelectorAll<HTMLElement>(
      '[data-ui-id]',
    ) ?? [])
      element.toggleAttribute(
        'data-authoring-selected',
        current && selectMode && element.dataset.uiId === node?.id,
      );
  }, [node?.id, current, selectMode, status]);
  const commit = (next: Draft, select?: string) => {
    if (!current || disabled || busy) return;
    onChange(uiDraftText(next));
    if (select) setSelected(select);
    setFieldError('');
    setStatus('草稿已修改，重新预览以校验');
  };
  const structure = (operation: 'add' | 'copy' | 'delete') => {
    if (!document || !current || disabled || busy) return;
    try {
      if (operation === 'add')
        commit(
          addUiNode(document, newId.trim(), newKind, newParent || null),
          newId.trim(),
        );
      else if (node && operation === 'copy') {
        const result = copyUiSubtree(document, node.id);
        commit(result.document, result.selected);
      } else if (node)
        commit(deleteUiSubtree(document, node.id, protectedNodes));
    } catch (reason) {
      setFieldError(String(reason));
    }
  };
  const update = () => {
    if (!document || !node || !fields || !current || disabled) return;
    try {
      const numbers = (value: string, n: number, anchor = false) => {
        const parts = value.split(',').map((s) => s.trim());
        const result = parts.map(Number);
        if (
          parts.some((s) => !s) ||
          result.length !== n ||
          result.some(
            (v) =>
              !Number.isFinite(v) ||
              Math.abs(v) > 1e9 ||
              (anchor && (v < 0 || v > 1)),
          )
        )
          throw Error('坐标格式无效，请使用逗号分隔有限数值；锚点范围为 0–1。');
        return result;
      };
      const min = numbers(fields.anchorsMin, 2, true),
        max = numbers(fields.anchorsMax, 2, true);
      if (min.some((v, i) => v > max[i]!))
        throw Error('最小锚点不能超过最大锚点。');
      const next = structuredClone(document),
        target = next.nodes.find((n) => n.id === node.id)!;
      if (['label', 'button'].includes(target.kind))
        Object.assign(
          target,
          editUiTextFlow(
            editUiTypography(
              target,
              fields.text,
              fields.textSize,
              fields.textAlign,
            ),
            fields.textWrap,
            fields.textOverflow,
            fields.textMaxLines,
          ),
        );
      if (!target.layout_item)
        Object.assign(target, {
          anchors_min: min,
          anchors_max: max,
          offsets: numbers(fields.offsets, 4),
        });
      Object.assign(target, {
        visible: fields.visible,
        enabled: fields.enabled,
      });
      commit(next);
    } catch (reason) {
      setFieldError(String(reason));
    }
  };
  const dimensions = (request?.size ?? size).split('x').map(Number);
  return (
    <section
      className="native-ui-document-editor"
      aria-label="原生 UI 文档编辑"
    >
      <div className="native-ui-editor-toolbar">
        <button
          disabled={disabled || busy || !document}
          onClick={() => {
            setBusy(true);
            setError('');
            setFieldError('');
            setAccepted('');
            setStatus('正在准备界面…');
            setRequest({ source, baseHash, size, nonce: Date.now() });
          }}
        >
          预览草稿
        </button>
        <button
          disabled={!request}
          onClick={() => {
            setRequest(undefined);
            setAccepted('');
            setBusy(false);
            setStatus('预览已关闭');
          }}
        >
          关闭预览
        </button>
        <button disabled={disabled} onClick={() => onHistory('undo')}>
          撤销
        </button>
        <button disabled={disabled} onClick={() => onHistory('redo')}>
          重做
        </button>
        <select
          aria-label="UI 预览尺寸"
          value={size}
          disabled={busy}
          onChange={(e) => setSize(e.target.value)}
        >
          <option value="640x360">640 × 360</option>
          <option value="960x540">960 × 540</option>
          <option value="1280x720">1280 × 720</option>
        </select>
        <label className="native-ui-editor-check">
          <input
            type="checkbox"
            checked={selectMode}
            disabled={busy}
            onChange={(e) => {
              setSelectMode(e.target.checked);
              setDrag(undefined);
            }}
          />
          选择／拖动
        </label>
        <output aria-live="polite">
          {accepted && !current && !busy ? '草稿已变化，预览待刷新' : status}
        </output>
      </div>
      {resources?.catalog && (
        <div className="native-ui-editor-toolbar" aria-label="项目 UI 资源与绑定">
          <span>{resources.projectFont ? `项目字体：${resources.projectFont.id} · ${resources.projectFont.faces.length} 个字面` : '固定引擎字体'}</span>
          <span>动作 {resources.catalog.bindings.length} · 状态 {resources.catalog.stateBindings.length}</span>
          <button type="button" disabled={busy || disabled} onClick={() => onOpenSource(resources.catalog!.source)}>编辑字体与绑定</button>
          <span>保存目录后重新预览；动作和状态在运行游戏时生效。</span>
        </div>
      )}
      {error && (
        <p className="native-ui-editor-error" role="alert">
          {error}
        </p>
      )}
      {fieldError && (
        <p className="native-ui-editor-error" role="alert">
          {fieldError}
        </p>
      )}
      {!document && (
        <p className="native-ui-editor-error" role="alert">
          源文档无法读取，请在下方源码编辑器中修正。
        </p>
      )}
      <div className="native-ui-editor-workarea">
        <div className="native-ui-editor-inspector">
          <label>
            节点
            <select
              aria-label="UI 节点"
              value={node?.id ?? ''}
              onChange={(e) => setSelected(e.target.value)}
            >
              {document?.nodes.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.id} · {n.kind}
                </option>
              ))}
            </select>
          </label>
          {fields && (
            <fieldset disabled={disabled || busy || !current}>
              {node && ['label', 'button'].includes(node.kind) && (
                <>
                  <label>
                    文本
                    <textarea
                      aria-label="UI 节点文本"
                      rows={3}
                      value={fields.text}
                      onChange={(e) =>
                        setFields({ ...fields, text: e.target.value })
                      }
                    />
                  </label>
                  <label>
                    字号
                    <input
                      type="number"
                      min={8}
                      max={96}
                      step="any"
                      aria-label="UI 文字字号"
                      value={fields.textSize}
                      onChange={(e) =>
                        setFields({ ...fields, textSize: e.target.value })
                      }
                    />
                  </label>
                  <label>
                    文字对齐
                    <select
                      aria-label="UI 文字对齐"
                      value={fields.textAlign}
                      onChange={(e) =>
                        setFields({ ...fields, textAlign: e.target.value })
                      }
                    >
                      <option value="left">左对齐</option>
                      <option value="center">居中</option>
                      <option value="right">右对齐</option>
                    </select>
                  </label>
                  <label>
                    换行方式
                    <select
                      aria-label="UI 文字换行"
                      value={fields.textWrap}
                      onChange={(e) =>
                        setFields({ ...fields, textWrap: e.target.value })
                      }
                    >
                      <option value="legacy">原始显式换行</option>
                      <option value="none">不自动换行</option>
                      <option value="word">按词换行</option>
                      <option value="grapheme">按字符换行</option>
                    </select>
                  </label>
                  {fields.textWrap !== 'legacy' && (
                    <>
                      <label>
                        超出范围
                        <select
                          aria-label="UI 文字溢出"
                          value={fields.textOverflow}
                          onChange={(e) =>
                            setFields({
                              ...fields,
                              textOverflow: e.target.value,
                            })
                          }
                        >
                          <option value="clip">裁剪</option>
                          <option value="ellipsis">显示省略号</option>
                        </select>
                      </label>
                      <label>
                        最大行数
                        <input
                          type="number"
                          min={1}
                          max={256}
                          step={1}
                          aria-label="UI 文字最大行数"
                          value={fields.textMaxLines}
                          onChange={(e) =>
                            setFields({
                              ...fields,
                              textMaxLines: e.target.value,
                            })
                          }
                        />
                      </label>
                    </>
                  )}
                </>
              )}
              {!node?.layout_item && (
                <>
                  <label>
                    最小锚点 X, Y
                    <input
                      aria-label="UI 最小锚点"
                      value={fields.anchorsMin}
                      onChange={(e) =>
                        setFields({ ...fields, anchorsMin: e.target.value })
                      }
                    />
                  </label>
                  <label>
                    最大锚点 X, Y
                    <input
                      aria-label="UI 最大锚点"
                      value={fields.anchorsMax}
                      onChange={(e) =>
                        setFields({ ...fields, anchorsMax: e.target.value })
                      }
                    />
                  </label>
                  <label>
                    偏移 左, 上, 右, 下
                    <input
                      aria-label="UI 节点偏移"
                      value={fields.offsets}
                      onChange={(e) =>
                        setFields({ ...fields, offsets: e.target.value })
                      }
                    />
                  </label>
                </>
              )}
              <label className="native-ui-editor-check">
                <input
                  type="checkbox"
                  checked={fields.visible}
                  onChange={(e) =>
                    setFields({ ...fields, visible: e.target.checked })
                  }
                />
                可见
              </label>
              <label className="native-ui-editor-check">
                <input
                  type="checkbox"
                  checked={fields.enabled}
                  onChange={(e) =>
                    setFields({ ...fields, enabled: e.target.checked })
                  }
                />
                启用
              </label>
              <button onClick={update}>应用节点修改</button>
            </fieldset>
          )}
          {document && node && (
            <NativeUiLayoutEditor
              document={document}
              node={node}
              bounds={bounds}
              disabled={disabled || busy || !current}
              onChange={commit}
              onError={setFieldError}
            />
          )}
          {document && (
            <NativeUiThemeEditor
              document={document}
              resolved={theme}
              disabled={disabled || busy || !current}
              onChange={commit}
              onError={setFieldError}
            />
          )}
          {document && node && (
            <NativeUiStyleEditor
              key={node.id}
              document={document}
              node={node}
              disabled={disabled || busy || !current}
              onChange={commit}
              onError={setFieldError}
            />
          )}
          {document && node && (
            <NativeUiComponentEditor
              projectRoot={projectRoot}
              token={token}
              document={document}
              node={node.id}
              disabled={disabled || busy || !current}
              files={componentFiles}
              onCreate={onCreateComponent}
              onChange={commit}
              onError={setFieldError}
            />
          )}
          <fieldset
            disabled={disabled || busy || !current}
            className="native-ui-editor-structure"
          >
            <legend>节点结构</legend>
            <div className="native-ui-editor-actions">
              <button disabled={!node} onClick={() => structure('copy')}>
                复制子树
              </button>
              <button
                disabled={!node}
                className="native-ui-editor-delete"
                onClick={() => structure('delete')}
              >
                删除子树
              </button>
            </div>
            <label>
              新节点 ID
              <input
                aria-label="UI 新节点 ID"
                value={newId}
                onChange={(e) => setNewId(e.target.value)}
              />
            </label>
            <label>
              类型
              <select
                aria-label="UI 新节点类型"
                value={newKind}
                onChange={(e) => setNewKind(e.target.value as typeof newKind)}
              >
                <option value="label">文本</option>
                <option value="panel">面板</option>
                <option value="button">按钮</option>
              </select>
            </label>
            <label>
              父节点
              <select
                aria-label="UI 新节点父级"
                value={newParent}
                onChange={(e) => setNewParent(e.target.value)}
              >
                <option value="">画布根节点</option>
                {document?.nodes
                  .filter((n) => !lockedNodes.has(n.id))
                  .map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.id}
                    </option>
                  ))}
              </select>
            </label>
            <button onClick={() => structure('add')}>添加节点</button>
          </fieldset>
          <p>修改进入当前草稿。保存沿用文件事务；预览不会触发玩法。</p>
        </div>
        <div className="native-ui-editor-viewport" aria-label="UI 预览画布">
          {request ? (
            <div
              key={request.nonce}
              className="native-ui-editor-stage"
              style={{ width: dimensions[0], height: dimensions[1] }}
              onPointerDownCapture={(event) => {
                if (
                  !selectMode ||
                  !current ||
                  disabled ||
                  !document ||
                  event.button !== 0 ||
                  !event.isPrimary
                )
                  return;
                event.preventDefault();
                event.stopPropagation();
                const root = canvas.current;
                if (!root) return;
                const hit = [
                  ...root.querySelectorAll<HTMLElement>('[data-ui-id]'),
                ]
                  .reverse()
                  .find((element) => {
                    const r = element.getBoundingClientRect();
                    return (
                      r.width > 0 &&
                      r.height > 0 &&
                      event.clientX >= r.left &&
                      event.clientX < r.right &&
                      event.clientY >= r.top &&
                      event.clientY < r.bottom
                    );
                  });
                if (!hit?.dataset.uiId) return;
                const id = hit.dataset.uiId;
                setSelected(id);
                setFieldError('');
                root.focus({ preventScroll: true });
                if (uiListLocked(document, id)) {
                  setFieldError('虚拟列表节点可选择；位置由原生列表布局管理。');
                  return;
                }
                if (document.nodes.find((n) => n.id === id)?.layout_item) {
                  setFieldError('位置由父容器管理；请使用布局与尺寸控件。');
                  return;
                }
                const r = hit.getBoundingClientRect(),
                  origin = root.getBoundingClientRect();
                event.currentTarget.setPointerCapture(event.pointerId);
                setDrag({
                  pointer: event.pointerId,
                  id,
                  source,
                  baseHash,
                  size,
                  x: event.clientX,
                  y: event.clientY,
                  dx: 0,
                  dy: 0,
                  left: r.left - origin.left,
                  top: r.top - origin.top,
                  width: r.width,
                  height: r.height,
                });
              }}
              onPointerMove={(event) => {
                if (drag && event.pointerId === drag.pointer) {
                  event.preventDefault();
                  event.stopPropagation();
                  setDrag({
                    ...drag,
                    dx: Math.round(event.clientX - drag.x),
                    dy: Math.round(event.clientY - drag.y),
                  });
                }
              }}
              onPointerUpCapture={(event) => {
                if (!selectMode) return;
                event.preventDefault();
                event.stopPropagation();
                if (!drag || event.pointerId !== drag.pointer) return;
                setDrag(undefined);
                if (event.currentTarget.hasPointerCapture(event.pointerId))
                  event.currentTarget.releasePointerCapture(event.pointerId);
                if (
                  document &&
                  current &&
                  !disabled &&
                  drag.source === source &&
                  drag.baseHash === baseHash &&
                  drag.size === size
                ) {
                  const dx = Math.round(event.clientX - drag.x),
                    dy = Math.round(event.clientY - drag.y);
                  if (dx || dy)
                    try {
                      commit(moveUiNode(document, drag.id, dx, dy), drag.id);
                    } catch (reason) {
                      setFieldError(String(reason));
                    }
                }
              }}
              onPointerCancel={() => setDrag(undefined)}
              onLostPointerCapture={() => setDrag(undefined)}
              onKeyDownCapture={(event) => {
                if (selectMode && event.key === 'Escape') {
                  event.stopPropagation();
                  setDrag(undefined);
                }
              }}
            >
              <div
                ref={canvas}
                inert={!current && !busy}
                className="native-ui-surface native-ui-editor-canvas"
                style={{ width: dimensions[0], height: dimensions[1] }}
              />
              {drag && current && drag.source === source && (
                <div
                  className="native-ui-editor-drag"
                  style={{
                    left: drag.left + drag.dx,
                    top: drag.top + drag.dy,
                    width: drag.width,
                    height: drag.height,
                  }}
                />
              )}
            </div>
          ) : (
            <p className="native-ui-editor-empty">
              预览当前草稿，检查原生布局与按钮交互。画布保持 100%
              逻辑尺寸，可滚动查看。
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
