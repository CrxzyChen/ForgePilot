import { useEffect, useRef, useState } from 'react';
import type {
  ExternalArtConfig,
  ExternalArtProbe,
} from '../../../../contracts/external-art.ts';
import type { CommandResult } from '../../../../contracts/commands/result.ts';
import './external-art.css';

const unwrap = <T,>(result: CommandResult<T>): T => {
  if (!result.ok) throw Error(`${result.error.code}: ${result.error.message}`);
  return result.value;
};
const paths = [
  {
    key: 'blenderExecutable',
    kind: 'blender',
    label: 'Blender 可执行文件',
    hint: '选择本机 Blender 程序。',
  },
  {
    key: 'mpfbAddonPath',
    kind: 'mpfb',
    label: 'MPFB2 插件目录',
    hint: '选择包含插件代码的 MPFB 目录。',
  },
  {
    key: 'mpfbAssetsPath',
    kind: 'assets',
    label: 'MPFB 资源目录',
    hint: '本机已准备的系统资源、服装与面部资源。',
  },
] as const;

/** Machine-local settings. Draft edits invalidate probe evidence immediately. */
export function ExternalArtSettings() {
  const [config, setConfig] = useState<ExternalArtConfig | null>(null);
  const [saved, setSaved] = useState<ExternalArtConfig | null>(null);
  const [probe, setProbe] = useState<ExternalArtProbe | null>(null);
  const [busy, setBusy] = useState<string | null>('load');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const owner = useRef(0);
  const pending = useRef(false);
  const dirty =
    !!config && paths.some(({ key }) => config[key] !== saved?.[key]);

  useEffect(() => {
    const epoch = ++owner.current;
    void window.aiGameStudio.externalArt
      .getConfig()
      .then((result) => {
        if (epoch !== owner.current) return;
        const value = unwrap(result);
        setConfig(value);
        setSaved(value);
        setBusy(null);
      })
      .catch((reason) => {
        if (epoch !== owner.current) return;
        setError(reason instanceof Error ? reason.message : String(reason));
        setBusy(null);
      });
    return () => {
      owner.current = epoch + 1;
    };
  }, []);

  const run = async (action: string, operation: () => Promise<void>) => {
    if (pending.current) return;
    pending.current = true;
    const epoch = owner.current;
    setBusy(action);
    setError('');
    setNotice('');
    try {
      await operation();
    } catch (reason) {
      if (epoch === owner.current)
        setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      pending.current = false;
      if (epoch === owner.current) setBusy(null);
    }
  };
  const edit = (key: (typeof paths)[number]['key'], value: string) => {
    setConfig((current) => (current ? { ...current, [key]: value } : current));
    setProbe(null);
    setNotice('');
  };
  const save = () =>
    run('save', async () => {
      if (!config) return;
      const epoch = owner.current;
      const value = unwrap(
        await window.aiGameStudio.externalArt.saveConfig(config),
      );
      if (epoch !== owner.current) return;
      setConfig(value);
      setSaved(value);
      setProbe(null);
      setNotice('已保存到本机。可以检测工具是否可用。');
    });
  const inspect = () =>
    run('probe', async () => {
      const epoch = owner.current;
      setProbe(null);
      const value = unwrap(await window.aiGameStudio.externalArt.probe());
      if (epoch === owner.current) setProbe(value);
    });

  return (
    <section
      className="settings-section external-art-settings"
      aria-label="外部美术工具"
      aria-busy={!!busy}
    >
      <header className="settings-section-header">
        <div>
          <strong>外部美术工具 · Blender ＋ MPFB2</strong>
          <small>
            可选的人物制作工具，仅在这台电脑使用。游戏构建和运行无需安装。
          </small>
        </div>
      </header>
      {paths.map(({ key, kind, label, hint }) => (
        <label className="settings-field-row" key={key}>
          <span>
            {label}
            <small>{hint}</small>
          </span>
          <span className="external-art-path">
            <input
              aria-label={label}
              value={config?.[key] ?? ''}
              disabled={!config || !!busy}
              onChange={(event) => edit(key, event.target.value)}
              spellCheck={false}
            />
            <button
              type="button"
              aria-label={`浏览${label}`}
              disabled={!config || !!busy}
              onClick={() =>
                void run(kind, async () => {
                  const epoch = owner.current;
                  const path = unwrap(
                    await window.aiGameStudio.externalArt.browsePath(kind),
                  );
                  if (epoch === owner.current && path !== null) edit(key, path);
                })
              }
            >
              浏览…
            </button>
          </span>
        </label>
      ))}
      <div className="external-art-actions">
        <button
          type="button"
          data-action="external-art-save"
          disabled={!config || !!busy || !dirty}
          onClick={() => void save()}
        >
          {busy === 'save' ? '正在保存…' : '保存本机配置'}
        </button>
        <button
          type="button"
          data-action="external-art-probe"
          disabled={!config || !!busy || dirty}
          onClick={() => void inspect()}
        >
          {busy === 'probe' ? '正在启动工具检测…' : '检测制作工具'}
        </button>
      </div>
      <p className="settings-section-summary">
        在“资源 →
        本地人物制作”中创建候选。模型审阅确认后才会加入项目；本机工具路径不会写入游戏项目。
      </p>
      {dirty && (
        <p className="external-art-status">配置已修改，保存后重新检测。</p>
      )}
      {notice && <output className="external-art-status">{notice}</output>}
      {probe && (
        <output className="external-art-status" data-state={probe.state}>
          {probe.message}
          {probe.blenderVersion && ` · Blender ${probe.blenderVersion}`}
          {probe.mpfbVersion && ` · MPFB ${probe.mpfbVersion}`}
        </output>
      )}
      {error && (
        <p className="external-art-status external-art-error" role="alert">
          {error}
        </p>
      )}
      {!config && !busy && (
        <button
          type="button"
          onClick={() =>
            void run('load', async () => {
              const epoch = owner.current;
              const value = unwrap(
                await window.aiGameStudio.externalArt.getConfig(),
              );
              if (epoch !== owner.current) return;
              setConfig(value);
              setSaved(value);
            })
          }
        >
          重新读取配置
        </button>
      )}
    </section>
  );
}
