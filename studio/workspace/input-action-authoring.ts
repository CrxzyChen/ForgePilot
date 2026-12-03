import { nativeInputActions } from '../compiler/native-input-actions.ts';
import { validateDeviceBindings } from '../compiler/native-device-bindings.ts';
import { GAME_SDK } from '../compiler/game-sdk-contract.ts';
import { ProjectError } from '../contracts/project.ts';
import type { FileState } from '../contracts/project-transaction.ts';
import { formatAuthoringJson } from './authoring-json.ts';
import { SceneRuntimeSources } from './scene-runtime-sources.ts';

export function defineInputAction(
  root: string,
  id: string,
  bindings: string[],
  source: string,
) {
  const sources = new SceneRuntimeSources(root);
  const entry = sources.manifests.get(GAME_SDK.manifest);
  if (!entry)
    throw new ProjectError(
      'PROJECT_SDK_UNSUPPORTED',
      '缺少 Game SDK 运行清单。',
    );
  const declarations = [...sources.manifests.values()].map((doc) =>
    nativeInputActions(doc.value.input_actions),
  );
  const path = 'input/actions.json';
  const value = JSON.parse(source) as {
    actions?: Array<{ id: string; bindings: string[] }>;
  };
  const actions = value.actions ?? [];
  const existing = actions.find((action) => action.id === id);
  if (existing) existing.bindings = bindings;
  else actions.push({ id, bindings });
  const before: FileState[] = [{ path, content: source }];
  const after: FileState[] = [
    { path, content: formatAuthoringJson({ ...value, actions }, source) },
  ];

  if (!declarations.some((actions) => Object.hasOwn(actions, id))) {
    // Match the numeric press/release actions supplied by the project templates.
    const selected = nativeInputActions({
      ...nativeInputActions(entry.value.input_actions),
      [id]: 'number',
    });
    declarations.push(selected);
    before.push({ path: GAME_SDK.manifest, content: entry.source });
    after.push({
      path: GAME_SDK.manifest,
      content: formatAuthoringJson(
        { ...entry.value, input_actions: selected },
        entry.source,
      ),
    });
  }
  validateDeviceBindings([{ id, bindings }], declarations);
  return { before, after };
}
