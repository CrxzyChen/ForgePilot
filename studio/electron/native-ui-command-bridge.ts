import { resolve } from 'node:path';
import { ProjectError } from '../contracts/project.ts';
import type { StudioCommandRegistry } from '../workspace/studio-command-registry.ts';

export async function dispatchNativeUiFontVerification(
  owner: Pick<StudioCommandRegistry, 'nativeUiFontVerification'>,
  activeRoot: string | null | undefined,
  projectRoot: unknown,
  token: unknown,
  id: unknown,
  isCurrent: () => boolean,
) {
  const current = () => {
    if (!activeRoot || typeof projectRoot !== 'string' || resolve(projectRoot) !== activeRoot || !isCurrent())
      throw new ProjectError('WORKSPACE_CHANGED', 'UI 所属项目已切换。');
  };
  current();
  if (typeof token !== 'string' || token.length > 256 || typeof id !== 'string' || id.length > 256)
    throw new ProjectError('NATIVE_UI_RESOURCE_INVALID', 'Expected a UI session token and semantic resource ID.');
  const verification = await owner.nativeUiFontVerification(token, id);
  current();
  return verification;
}

export async function dispatchNativeUiResource(
  owner: Pick<StudioCommandRegistry, 'nativeUiResource'>,
  activeRoot: string | null | undefined,
  projectRoot: unknown,
  token: unknown,
  id: unknown,
  isCurrent: () => boolean,
) {
  const current = () => {
    if (!activeRoot || typeof projectRoot !== 'string' || resolve(projectRoot) !== activeRoot || !isCurrent())
      throw new ProjectError('WORKSPACE_CHANGED', 'UI 所属项目已切换。');
  };
  current();
  if (typeof token !== 'string' || token.length > 256 || typeof id !== 'string' || id.length > 256)
    throw new ProjectError('NATIVE_UI_RESOURCE_INVALID', 'Expected a UI session token and semantic resource ID.');
  const resource = await owner.nativeUiResource(token, id);
  current();
  return resource;
}

/** Capture the workspace before awaiting; a request cannot migrate to a new project. */
export async function dispatchNativeUi(
  owner: Pick<StudioCommandRegistry, 'executeNativeUi'>,
  activeRoot: string | null | undefined,
  projectRoot: unknown,
  command: string,
  input: unknown,
  isCurrent: () => boolean,
): Promise<unknown> {
  const changed = () =>
    new ProjectError('WORKSPACE_CHANGED', 'UI 所属项目已切换。');
  if (
    !activeRoot ||
    typeof projectRoot !== 'string' ||
    resolve(projectRoot) !== activeRoot ||
    !isCurrent()
  )
    throw changed();
  const result = await owner.executeNativeUi(command, input);
  if (!isCurrent()) throw changed();
  return result;
}
