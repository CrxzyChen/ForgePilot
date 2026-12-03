import type { RuntimeSessionSummary } from '../../workspace/workspace-types.ts';
import { frozenData } from '../../resource-validation/native-immutable-data.ts';
import type { WorkbenchRuntimeStore } from './workbench-runtime-store.ts';

type EffectsSnapshot = {
  sessionId: RuntimeSessionSummary['sessionId'];
  generation: RuntimeSessionSummary['generation'];
  status: RuntimeSessionSummary['status'];
  audioEvents: RuntimeSessionSummary['audioEvents'];
  projectedAssetPaths: readonly string[];
  observationFramePath: string | undefined;
  previewRevision: number;
};

/** Resource and legacy audio consumers do not need unrelated Tick updates.
 * The native audio owner continues to subscribe to every reliable publication. */
export function createWorkbenchRuntimeEffectsSource(store: WorkbenchRuntimeStore, assetPreviews: Record<string, string>) {
  let previous: RuntimeSessionSummary | undefined;
  let selected: EffectsSnapshot | undefined;
  let previousResourceInput: unknown;
  let resources: NonNullable<RuntimeSessionSummary['renderSnapshot']>['payload']['resources'] | undefined;
  let missing = false;
  let retryRevision = 0;
  const getSnapshot = (): EffectsSnapshot => {
    const current = store.getSnapshot();
    if (current === previous) return selected!;
    const nextResources = current.renderSnapshot?.payload.resources;
    // Do not retain a mutable empty list. A later publication with added events
    // is read again, including when the caller reuses the same array identity.
    const audioEvents = current.audioEvents?.length === 0 ? undefined : current.audioEvents;
    const immutableResources = frozenData(nextResources);
    const originalResourceInput = immutableResources && frozenData(current.audioEvents)
      ? nextResources : current.renderSnapshot;
    const reusePaths = selected && resources === nextResources &&
      selected.audioEvents === audioEvents && immutableResources && frozenData(audioEvents);
    const projectedAssetPaths = reusePaths ? selected!.projectedAssetPaths : [
      ...(nextResources ?? []),
      ...(audioEvents ?? []).flatMap(event => event.payload.clip ? [event.payload.clip] : []),
    ].map(resource => resource.projectPath).filter((path, index, values) => values.indexOf(path) === index);
    // A new preview map creates a new source. Stable paths need no recurring
    // resource scan after a successful preview, including fresh empty events.
    if (!selected || projectedAssetPaths !== selected.projectedAssetPaths)
      missing = projectedAssetPaths.some(path => !/\.(glb|obj)$/iu.test(path) && !assetPreviews[path]);
    // Preserve the old projection/snapshot retry triggers while a preview is
    // pending or failed, even when an empty audio list was normalized above.
    if (missing && (!previous || previous.audioEvents !== current.audioEvents ||
      previousResourceInput !== originalResourceInput || previous.renderSnapshot !== current.renderSnapshot)) retryRevision++;
    const observationFramePath = current.latestObservation?.frameArtifact.path;
    const previewRevision = missing ? retryRevision : 0;
    const same = selected && selected.sessionId === current.sessionId && selected.generation === current.generation &&
      selected.status === current.status && selected.audioEvents === audioEvents &&
      selected.projectedAssetPaths === projectedAssetPaths && selected.observationFramePath === observationFramePath &&
      selected.previewRevision === previewRevision;
    previous = current;
    previousResourceInput = originalResourceInput;
    resources = nextResources;
    if (!same) selected = {sessionId: current.sessionId, generation: current.generation, status: current.status,
      audioEvents, projectedAssetPaths, observationFramePath, previewRevision};
    return selected!;
  };
  getSnapshot();
  return {
    getSnapshot,
    subscribe(this: void, listener: () => void) {
      let observed = getSnapshot();
      return store.subscribe(() => {
        const next = getSnapshot();
        if (next !== observed) { observed = next; listener(); }
      });
    },
  };
}
