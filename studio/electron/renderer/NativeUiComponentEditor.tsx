import { useLayoutEffect, useRef, useState } from 'react';
import {
  extractUiComponent,
  insertUiComponent,
} from './native-ui-component-edits.ts';
import {
  uiDraftText,
  uiListLocks,
  type UiAuthoringDocument,
} from './native-ui-authoring-edits.ts';

export function NativeUiComponentEditor(props: {
  projectRoot: string;
  token: string;
  document: UiAuthoringDocument;
  node: string;
  disabled: boolean;
  files: readonly string[];
  onCreate: (path: string, source: string) => Promise<void>;
  onChange: (document: UiAuthoringDocument, selected: string) => void;
  onError: (message: string) => void;
}) {
  const [path, setPath] = useState('ui/components/panel.ui-component.json');
  const [selected, setSelected] = useState('');
  const [instance, setInstance] = useState('panel');
  const [parent, setParent] = useState('');
  const [loaded, setLoaded] = useState<{
    path: string;
    hash: string;
    document: UiAuthoringDocument;
    images: string[];
  }>();
  const [busy, setBusy] = useState(false),
    [status, setStatus] = useState('');
  const latest = useRef<typeof props | undefined>(props);
  useLayoutEffect(() => {
    latest.current = props;
    return () => {
      latest.current = undefined;
    };
  }, [props]);
  const live = () =>
    latest.current?.document === props.document &&
    latest.current.token === props.token &&
    !latest.current.disabled;
  const run = async (task: () => Promise<void>) => {
    if (busy || props.disabled) return;
    setBusy(true);
    setStatus('处理中…');
    try {
      await task();
    } catch (e) {
      if (live()) {
        setStatus(String(e));
        props.onError(String(e));
      }
    } finally {
      setBusy(false);
    }
  };
  const read = async (source: string) => {
    const reply = await window.aiGameStudio.workspace.readText(source);
    if (!reply.ok) throw Error(reply.error.message);
    if (!live()) throw Error('目标文档已变化，请重新选择组件。');
    return reply.value;
  };
  const load = () =>
    run(async () => {
      setLoaded(undefined);
      const saved = await read(selected);
      const result = await window.aiGameStudio.workspace.nativeUi(
        props.projectRoot,
        'authoring.ui.component.inspect',
        {
          token: props.token,
          source: selected,
          draft: saved.source,
          baseHash: saved.hash,
        },
      );
      if (!result.ok) throw Error(result.error.message);
      if (!live()) return;
      const value = result.value as {
        version: string;
        source: string;
        baseHash: string;
        draft: string;
        images: string[];
      };
      if (
        value.version !== 'native-ui-component-view/1' ||
        value.source !== selected ||
        value.baseHash !== saved.hash ||
        value.draft !== saved.source
      )
        throw Error('组件版本回执不匹配。');
      const document = JSON.parse(value.draft) as UiAuthoringDocument;
      // Validate the single-root/component constraints before showing it as ready.
      insertUiComponent(
        { ...props.document, nodes: [], styles: undefined },
        document,
        'inspection',
        null,
      );
      setLoaded({
        path: selected,
        hash: saved.hash,
        document,
        images: value.images,
      });
      setStatus(
        `已校验 ${document.nodes.length} 个节点 · ${value.images.length} 个图片依赖`,
      );
    });
  const locked = uiListLocks(props.document);
  return (
    <fieldset
      disabled={props.disabled || busy}
      className="native-ui-editor-components"
    >
      <legend>可复用组件</legend>
      <label>
        新组件文件
        <input
          aria-label="UI 组件导出路径"
          value={path}
          onChange={(e) => setPath(e.target.value)}
        />
      </label>
      <button
        onClick={() =>
          void run(async () => {
            if (!path.endsWith('.ui-component.json'))
              throw Error('组件文件需以 .ui-component.json 结尾。');
            const text = uiDraftText(
              extractUiComponent(props.document, props.node),
            );
            await props.onCreate(path.trim(), text);
            if (live()) {
              setSelected(path.trim());
              setLoaded(undefined);
              setStatus('组件已创建；源文件不随实例修改。');
            }
          })
        }
      >
        选中子树另存为组件
      </button>
      <label>
        项目组件
        <select
          aria-label="UI 组件文件"
          value={selected}
          onChange={(e) => {
            setSelected(e.target.value);
            setLoaded(undefined);
            setStatus('请校验所选组件');
          }}
        >
          <option value="">选择组件文件</option>
          {props.files.map((file) => (
            <option key={file} value={file}>
              {file}
            </option>
          ))}
        </select>
      </label>
      <button disabled={!selected} onClick={() => void load()}>
        校验组件与依赖
      </button>
      <label>
        实例名
        <input
          aria-label="UI 组件实例名"
          value={instance}
          onChange={(e) => setInstance(e.target.value)}
        />
      </label>
      <label>
        引入父节点
        <select
          aria-label="UI 组件父节点"
          value={parent}
          onChange={(e) => setParent(e.target.value)}
        >
          <option value="">画布根节点</option>
          {props.document.nodes
            .filter((n) => !locked.has(n.id))
            .map((n) => (
              <option key={n.id} value={n.id}>
                {n.id}
              </option>
            ))}
        </select>
      </label>
      <button
        disabled={!loaded}
        onClick={() =>
          void run(async () => {
            if (!loaded) return;
            const saved = await read(loaded.path);
            if (saved.hash !== loaded.hash) {
              setLoaded(undefined);
              throw Error('组件文件已变化，请重新校验。');
            }
            const result = insertUiComponent(
              props.document,
              loaded.document,
              instance.trim(),
              parent || null,
            );
            if (live()) {
              props.onChange(result.document, result.selected);
              setStatus('已引入草稿；预览后保存。');
            }
          })
        }
      >
        引入当前草稿
      </button>
      <output aria-live="polite">{status}</output>
      {loaded && (
        <p>
          源版本 {loaded.hash.slice(0, 12)} ·{' '}
          {loaded.images.length ? loaded.images.join('、') : '无图片依赖'}
        </p>
      )}
      <p>
        未指定皮肤的节点使用目标主题。动作和状态绑定不携带；图片须先导入目标项目。引入后独立编辑，不自动跟随组件升级。
      </p>
    </fieldset>
  );
}
