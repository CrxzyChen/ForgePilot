import { useEffect, useState, useSyncExternalStore } from 'react';
import { Settings } from 'lucide-react';
import type { SettingsSession } from '../../studio/electron/renderer/features/settings/index.ts';

/** Test-only document, copied into the settings slice in the isolated drill. */
export function SettingsInspectorPanel({
  session,
  projectRoot,
}: {
  session: SettingsSession;
  projectRoot: string;
}) {
  const snapshot = useSyncExternalStore(session.subscribe, session.getSnapshot);
  const [refreshes, setRefreshes] = useState(0);
  const [width, setWidth] = useState(window.innerWidth);
  useEffect(() => {
    const resize = () => setWidth(window.innerWidth);
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, []);
  return (
    <div className="settings-editor" data-r9-settings-inspector>
      <header>
        <Settings />
        <div>
          <h2>设置概览演练</h2>
          <p>只读查看当前工作区设置</p>
        </div>
      </header>
      <section className="settings-section">
        <label className="settings-field-row">
          项目{' '}
          <output data-project-root={projectRoot} title={projectRoot}>
            {projectRoot.split(/[\\/]/).at(-1)}
          </output>
        </label>
        <label className="settings-field-row">
          设置范围 <output data-settings-scope>{snapshot.settingsScope}</output>
        </label>
        <label className="settings-field-row">
          视口宽度 <output data-viewport-width>{width}</output>
        </label>
        <label className="settings-field-row">
          本次查看次数 <output data-refresh-count>{refreshes}</output>
          <button onClick={() => setRefreshes((count) => count + 1)}>
            刷新概览
          </button>
        </label>
      </section>
    </div>
  );
}
