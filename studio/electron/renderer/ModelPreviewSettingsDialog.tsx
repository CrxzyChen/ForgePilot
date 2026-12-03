import type { CommandResult } from '../../contracts/commands/result.ts';
import { useEffect, useRef, useState } from 'react';
import { SourceEditor } from './SourceEditor.tsx';
import { MODEL_PREVIEW_SETTINGS_PATH, parseModelPreviewSettings, type ModelPreviewSettings } from '../../model/model-preview-settings.ts';

import './model-preview-settings.css';

function unwrap<T>(value: CommandResult<T>): T {
  if (!value.ok) throw new Error(value.error.message);
  return value.value;
}
export async function loadPreviewSettings() {
  const snapshot = unwrap(await window.aiGameStudio.workspace.snapshot());
  if (!snapshot.files.some((file) => file.path === MODEL_PREVIEW_SETTINGS_PATH))
    return null;
  const file = unwrap(
    await window.aiGameStudio.workspace.readText(MODEL_PREVIEW_SETTINGS_PATH),
  );
  return { ...file, settings: parseModelPreviewSettings(file.source) };
}
export function ModelPreviewSettingsDialog({
  initial,
  fallback,
  onPreview,
  onSaved,
  onClose,
}: {
  initial: { source: string; hash: string } | null;
  fallback: ModelPreviewSettings;
  onPreview: (settings: ModelPreviewSettings) => void;
  onSaved: () => Promise<void>;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [source, setSource] = useState(
    initial?.source ?? JSON.stringify(fallback, null, 2) + '\n',
  );
  const [saved, setSaved] = useState(initial);
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState(
    initial ? '项目预览配置' : '尚未创建 · 保存后供项目共用',
  );
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  const apply = () => {
    try {
      onPreview(parseModelPreviewSettings(source));
      setError('');
      setMessage('预览已应用 · 尚未保存的修改不会写入项目');
    } catch (reason) {
      setError(String(reason));
    }
  };
  const save = async () => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError('');
    try {
      parseModelPreviewSettings(source);
      unwrap(
        await window.aiGameStudio.workspace.execute(
          saved ? 'project.file.write' : 'project.file.create',
          {
            path: MODEL_PREVIEW_SETTINGS_PATH,
            content: source,
            ...(saved ? { baseHash: saved.hash } : {}),
          },
        ),
      );
      const file = unwrap(
        await window.aiGameStudio.workspace.readText(
          MODEL_PREVIEW_SETTINGS_PATH,
        ),
      );
      setSaved(file);
      setSource(file.source);
      await onSaved();
      setMessage('配置已保存');
    } catch (reason) {
      setError(String(reason));
    } finally {
      running.current = false;
      setBusy(false);
    }
  };
  return (
    <dialog
      ref={dialog}
      className="studio-text-dialog model-resource-dialog model-preview-settings-dialog"
      aria-labelledby="model-preview-settings-title"
      onCancel={(event) => {
        event.preventDefault();
        if (!running.current) onClose();
      }}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
        }}
      >
        <header>
          <strong id="model-preview-settings-title">模型预览配置</strong>
          <button type="button" disabled={busy} onClick={onClose}>
            关闭
          </button>
        </header>
        <div className="model-preview-settings-description">
          <p>
            项目共用灯光、相机与阴影设置；不修改游戏场景。srgb 为固定 SDR 显示。
          </p>
          <output>{message}</output>
          {error && <p role="alert">{error}</p>}
        </div>
        <div className="model-preview-settings-source">
          <SourceEditor
            path={MODEL_PREVIEW_SETTINGS_PATH}
            source={source}
            dirty={source !== saved?.source}
            disabled={busy}
            onChange={setSource}
            onSave={() => void save()}
            onDiagnostics={() => {}}
          />
        </div>
        <footer>
          <button type="button" disabled={busy} onClick={apply}>
            预览配置
          </button>
          <button type="button" disabled={busy} onClick={() => void save()}>
            {busy ? '正在保存…' : '保存预览配置'}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setSource(
                saved?.source ?? JSON.stringify(fallback, null, 2) + '\n',
              );
              setError('');
            }}
          >
            还原草稿
          </button>
        </footer>
      </form>
    </dialog>
  );
}
