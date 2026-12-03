import { open } from 'node:fs/promises';
import { join } from 'node:path';
import { ProjectError } from '../contracts/project.ts';

/** Cold startup metadata, bounded before allocation; never read on a Tick. */
export async function readNativePhysicalActions(
  root: string,
  inputType: (action: string) => string | undefined,
  projectTypes?: (actions: string[]) => Promise<Record<string, string>>,
): Promise<Set<string>> {
  const invalid = (): never => {
    throw new ProjectError(
      'NATIVE_PLAYER_INPUT_DECLARATION',
      'Invalid physical input bindings.',
    );
  };
  const file = await open(join(root, 'input/actions.json'), 'r');
  let text: string;
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.size < 1 || stat.size > 1024 * 1024) invalid();
    const bytes = Buffer.alloc(stat.size + 1);
    let offset = 0;
    while (offset < bytes.length) {
      const result = await file.read(
        bytes,
        offset,
        bytes.length - offset,
        null,
      );
      if (!result.bytesRead) break;
      offset += result.bytesRead;
    }
    if (offset !== stat.size || (await file.stat()).size !== stat.size)
      invalid();
    text = bytes.subarray(0, offset).toString('utf8');
  } finally {
    await file.close();
  }
  let bindings: { actions?: Array<{ id: string; bindings: string[] }> };
  try {
    bindings = JSON.parse(text);
  } catch {
    return invalid();
  }
  if (
    !bindings ||
    !Array.isArray(bindings.actions) ||
    bindings.actions.length > 256 ||
    bindings.actions.some(
      (a) =>
        !a ||
        typeof a.id !== 'string' ||
        !Array.isArray(a.bindings) ||
        a.bindings.some((b) => typeof b !== 'string'),
    ) ||
    new Set(bindings.actions.map((a) => a.id)).size !== bindings.actions.length
  )
    invalid();
  const admitted = projectTypes
    ? await projectTypes(bindings.actions!.map(a => a.id))
    : undefined;
  const type = (action: string) => admitted
    ? Object.hasOwn(admitted, action) ? admitted[action] : undefined
    : inputType(action);
  if (bindings.actions!.some(a => !type(a.id))) invalid();
  return new Set(
    bindings
      .actions!.filter(
        (a) =>
          a.bindings.length > 0 &&
          ['number', 'boolean'].includes(type(a.id) ?? ''),
      )
      .map((a) => a.id),
  );
}
