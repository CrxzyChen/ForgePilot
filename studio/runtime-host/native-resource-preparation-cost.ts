import { prepareNativeSessionDefinition } from '../compiler/native-project-loader.ts';
import { NativeResourceCostObserver } from '../compiler/native-resource-cost.ts';
import { NativeResourcePreparationCostObserver } from '../compiler/native-resource-preparation-cost.ts';

export type NativeResourceDecodePreparation = {
  version: 'native-resource-decode-preparation/1';
  scope: 'synchronous-compiler-preparation';
  operation: NativeResourcePreparationCost['operation'];
  manifestPath: string;
  projectRevision: string | null;
  status: 'PREPARED' | 'FAILED';
  compiler: ReturnType<NativeResourcePreparationCostObserver['snapshot']>;
  player: ReturnType<NonNullable<NativeResourcePreparationCostObserver['player']>['snapshot']>;
  unavailable: readonly ['window-decode', 'background-audio-decode', 'gpu-residency', 'backend-phases'];
};

export type NativeResourcePreparationCost = {
  version: 'native-resource-preparation-cost/1';
  operation: 'open' | 'replace-scene' | 'save-revision' | 'restore';
  manifestPath: string;
  projectRevision: string | null;
  status: 'PREPARED' | 'FAILED';
  data: ReturnType<NativeResourceCostObserver['snapshot']>;
  decode?: NativeResourceDecodePreparation;
};

/** The session owns this report; cached compiler definitions never retain it. */
export function prepareWithResourceCost(
  args: Parameters<typeof prepareNativeSessionDefinition>,
  operation: NativeResourcePreparationCost['operation'],
  publish?: (report: NativeResourcePreparationCost) => void,
  observeDecode = false,
) {
  if (!publish) return prepareNativeSessionDefinition(...args);
  const observer = new NativeResourceCostObserver();
  const phases = observeDecode ? new NativeResourcePreparationCostObserver(true) : undefined;
  let definition: ReturnType<typeof prepareNativeSessionDefinition> | undefined;
  try {
    definition = prepareNativeSessionDefinition(args[0], args[1], args[2], args[3], observer, phases);
    return definition;
  } finally {
    publish({
      version: 'native-resource-preparation-cost/1', operation,
      manifestPath: args[1] ?? 'scripts/runtime.json',
      projectRevision: definition?.command.project_revision ?? null,
      status: definition ? 'PREPARED' : 'FAILED', data: observer.snapshot(),
      ...(phases ? { decode: {
        version: 'native-resource-decode-preparation/1', scope: 'synchronous-compiler-preparation', operation,
        manifestPath: args[1] ?? 'scripts/runtime.json', projectRevision: definition?.command.project_revision ?? null,
        status: definition ? 'PREPARED' : 'FAILED', compiler: phases.snapshot(), player: phases.player!.snapshot(),
        unavailable: ['window-decode', 'background-audio-decode', 'gpu-residency', 'backend-phases'],
      } } : {}),
    });
  }
}
