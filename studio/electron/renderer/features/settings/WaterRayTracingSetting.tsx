import { useEffect, useState } from 'react';
import type { CommandResult } from '../../../../contracts/commands/result.ts';

const manifest = 'scripts/runtime.json';
function unwrap<T>(result: CommandResult<T>): T {
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}

export function WaterRayTracingSetting() {
  const [file, setFile] = useState<{ source: string; hash: string } | null>(
    null,
  );
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const workspace = window.aiGameStudio.workspace;
  useEffect(() => {
    let active = true;
    workspace
      .readText(manifest)
      .then((result) => {
        if (active && result.ok) setFile(result.value);
      })
      .catch((reason) => {
        if (active) setMessage(String(reason));
      });
    return () => {
      active = false;
    };
  }, [workspace]);
  let version: unknown;
  try {
    version = file && JSON.parse(file.source).renderingFeatures?.version;
  } catch {
    version = null;
  }
  const applicable =
    version === 'rendering-mobile3d/5' || version === 'rendering-mobile3d/6';
  async function save(on: boolean) {
    if (!file || !applicable || busy) return;
    setBusy(true);
    try {
      const source = JSON.parse(file.source);
      source.renderingFeatures.version = on
        ? 'rendering-mobile3d/6'
        : 'rendering-mobile3d/5';
      // Preserve surrounding author formatting when this profile token is unique.
      const token = JSON.stringify(version);
      const content =
        file.source.indexOf(token) === file.source.lastIndexOf(token)
          ? file.source.replace(
              token,
              JSON.stringify(source.renderingFeatures.version),
            )
          : JSON.stringify(source, null, 2) + '\n';
      unwrap(
        await workspace.execute('project.file.write', {
          path: manifest,
          content,
          baseHash: file.hash,
        }),
      );
      setFile(unwrap(await workspace.readText(manifest)));
      setMessage('已保存，下次启动 Player 预览或构建时生效。');
    } catch (reason) {
      setMessage(String(reason));
      const current = await workspace.readText(manifest);
      if (current.ok) setFile(current.value);
    } finally {
      setBusy(false);
    }
  }
  return (
    <label>
      <span>
        实时光追 · 水面反射
        <small aria-live="polite">
          {message ||
            (applicable
              ? '支持光追的设备显示场景倒影，其他设备使用原有水面。'
              : '此选项适用于带天气和阴影的移动 3D 渲染配置。')}
        </small>
      </span>
      <select
        aria-label="实时光追 · 水面反射"
        disabled={!applicable || busy}
        value={version === 'rendering-mobile3d/6' ? 'auto' : 'off'}
        onChange={(event) => void save(event.target.value === 'auto')}
      >
        <option value="off">关闭</option>
        <option value="auto">按设备启用</option>
      </select>
    </label>
  );
}
