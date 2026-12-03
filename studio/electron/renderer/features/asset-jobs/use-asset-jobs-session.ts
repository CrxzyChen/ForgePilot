import { useEffect, useState, useSyncExternalStore } from 'react';
import { AssetJobsSession } from './asset-jobs-session.ts';
import type { CommandResult } from '../../../../contracts/commands/result.ts';
const unwrap = <T>(result: CommandResult<T>): T => {
  if (!result.ok)
    throw new Error(`${result.error.code}: ${result.error.message}`);
  return result.value;
};

export function useAssetJobsSession(
  active: boolean,
  onRouting: (source: string) => void,
  onError: (message: string | null) => void,
) {
  const [session] = useState(
    () =>
      new AssetJobsSession({
        commands: window.aiGameStudio.workspace.assetJobs,
        list: async () =>
          unwrap(await window.aiGameStudio.workspace.assetJobs.list()),
        providers: async () =>
          unwrap(await window.aiGameStudio.workspace.assetJobs.providers()),
        preview: async (jobId, candidateId) =>
          unwrap(
            await window.aiGameStudio.workspace.assetJobs.preview(
              jobId,
              candidateId,
            ),
          ).dataUrl,
        readRouting: async () => {
          const result = await window.aiGameStudio.workspace.readText(
            '.ai/tool-routing.json',
          );
          return result.ok ? result.value.source : null;
        },
        onRouting,
      }),
  );
  useEffect(() => session.setRoutingReceiver(onRouting), [session, onRouting]);
  const snapshot = useSyncExternalStore(session.subscribe, session.getSnapshot);
  useEffect(() => session.connect(), [session]);
  useEffect(
    () =>
      session.poll(active, (error) =>
        onError(
          `${active ? '资源任务' : '审批任务'}刷新失败：${String(error)}`,
        ),
      ),
    [session, active, onError],
  );
  return { session, ...snapshot };
}
