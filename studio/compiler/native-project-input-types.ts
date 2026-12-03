import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { ProjectError } from '../contracts/project.ts';
import { prepareNativeProjectDefinition } from './native-project-loader.ts';
import { readNativeSceneCatalog } from './native-scene-catalog.ts';
import type { NativeUiCompilerBackendV2 } from './native-ui-backend-v2.ts';

/** Worker-only cold admission. Bindings are project-wide; input values remain scene-local. */
export function nativeProjectInputTypes(
  root: string,
  actions: string[],
  current: Record<string, string>,
  manifest: string,
  backend?: NativeUiCompilerBackendV2,
): Record<string, string> {
  if (!Array.isArray(actions) || actions.length > 256 ||
      actions.some(action => typeof action !== 'string' || action.length > 256))
    throw new ProjectError('NATIVE_INPUT_DECLARATION', 'Invalid bound action query.');
  const types: Record<string, string> = Object.create(null);
  const merge = (declarations: Record<string, string>) => {
    for (const action of actions) {
      const kind = Object.hasOwn(declarations, action) ? declarations[action] : undefined;
      // An action may change type across scenes. Retain it if any admitted
      // scene can consume physical scalar input; dispatch checks the live type.
      if (kind && (!types[action] || kind === 'number' || kind === 'boolean'))
        types[action] = kind;
    }
  };
  merge(current);
  if (existsSync(join(root, 'scripts/scenes.json'))) {
    const manifests = new Set(['scripts/runtime.json', ...readNativeSceneCatalog(root).values()]);
    manifests.delete(manifest);
    for (const path of manifests)
      merge(prepareNativeProjectDefinition(root, path, backend).command.input_actions);
  }
  return types;
}
