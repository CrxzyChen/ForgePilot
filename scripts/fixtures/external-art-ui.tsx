/** Controlled host fixture for the real optional-tool React controls. Never a product entry. */
import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ExternalArtSettings } from '../../studio/electron/renderer/features/external-art/ExternalArtSettings.tsx';
import { LocalCharacterPanel } from '../../studio/electron/renderer/features/external-art/LocalCharacterPanel.tsx';
import type { StudioDesktopApi } from '../../studio/electron/contracts.ts';
import type {
  ExternalArtConfig,
  ExternalArtJob,
} from '../../studio/contracts/external-art.ts';

const state = {
  config: {
    version: 'external-art-config/1',
    blenderExecutable: '',
    mpfbAddonPath: '',
    mpfbAssetsPath: '',
  } as ExternalArtConfig,
  jobs: [] as ExternalArtJob[],
  calls: [] as Array<{ operation: string; input?: unknown }>,
  reviewed: [] as string[],
  failProbe: false,
  failConfig: false,
  failList: false,
  holdStart: false,
  releaseStart: null as null | (() => void),
};
const ok = <T,>(value: T) => ({
  ok: true as const,
  value: structuredClone(value),
});
const api: StudioDesktopApi['externalArt'] = {
  getConfig: async () => {
    state.calls.push({ operation: 'getConfig' });
    if (state.failConfig)
      return {
        ok: false,
        error: { code: 'FIXTURE_CONFIG_FAILED', message: '配置读取故障控制' },
      };
    return ok(state.config);
  },
  saveConfig: async (config) => {
    state.calls.push({ operation: 'saveConfig', input: config });
    state.config = structuredClone(config);
    return ok(state.config);
  },
  browsePath: async (kind) => {
    state.calls.push({ operation: 'browsePath', input: kind });
    return ok(
      kind === 'blender'
        ? 'D:/Optional Tools/Blender/blender.exe'
        : `D:/Optional Tools/${kind}`,
    );
  },
  probe: async () => {
    state.calls.push({ operation: 'probe' });
    const configured = !!(
      state.config.blenderExecutable &&
      state.config.mpfbAddonPath &&
      state.config.mpfbAssetsPath
    );
    return ok({
      state: state.failProbe
        ? 'unavailable'
        : configured
          ? 'ready'
          : 'not-configured',
      message: state.failProbe
        ? 'MPFB 资源包缺失，请检查配置。'
        : configured
          ? '人物制作工具已就绪。'
          : '尚未配置 Blender 和 MPFB 路径。',
      blenderVersion: configured ? 'fixture-version' : null,
      mpfbVersion: configured ? 'fixture-version' : null,
      assetsReady: configured && !state.failProbe,
    });
  },
  listJobs: async (root) => {
    state.calls.push({ operation: 'listJobs', input: root });
    if (state.failList)
      return {
        ok: false,
        error: { code: 'FIXTURE_READ_FAILED', message: '状态读取故障控制' },
      };
    return ok(state.jobs.filter((job) => job.projectRoot === root));
  },
  start: async (input) => {
    state.calls.push({ operation: 'start', input });
    const job: ExternalArtJob = {
      version: 'external-art-job/1',
      id: `fixture-job:${state.jobs.length + 1}`,
      projectRoot: input.projectRoot,
      status: 'running',
      stage: 'generate',
      message: '正在构建人物与眼部绑定。',
      startedAt: new Date().toISOString(),
      finishedAt: null,
      assetJobId: null,
      candidateId: null,
      sourceDirectory: '.aigame/local/external-art/fixture',
      spec: structuredClone(input.spec),
      error: null,
    };
    state.jobs.unshift(job);
    if (state.holdStart)
      await new Promise<void>((resolve) => {
        state.releaseStart = resolve;
      });
    return ok(job);
  },
  cancel: async ({ projectRoot, id }) => {
    state.calls.push({ operation: 'cancel', input: { projectRoot, id } });
    const job = state.jobs.find(
      (job) => job.id === id && job.projectRoot === projectRoot,
    )!;
    job.status = 'cancelled';
    job.finishedAt = new Date().toISOString();
    job.message = '任务已取消，未登记候选。';
    return ok(job);
  },
};
Object.defineProperty(window, 'aiGameStudio', { value: { externalArt: api } });
Object.assign(window, { __externalArtUI: state });
function App() {
  const [view, setView] = useState('settings');
  return (
    <>
      <nav className="external-art-test-navigation">
        <button onClick={() => setView('settings')}>工具设置</button>
        <button onClick={() => setView('resources')}>项目资源</button>
        <button onClick={() => setView('empty')}>离开面板</button>
      </nav>
      {view === 'settings' && (
        <main className="settings-editor">
          <ExternalArtSettings />
        </main>
      )}
      {view === 'resources' && (
        <main className="side-tool asset-workflow external-art-test-resources">
          <LocalCharacterPanel
            projectRoot="fixture-project"
            onReview={async (jobId, candidateId) => {
              state.reviewed.push(`${jobId}/${candidateId}`);
            }}
          />
        </main>
      )}
    </>
  );
}
createRoot(document.getElementById('root')!).render(<App />);
