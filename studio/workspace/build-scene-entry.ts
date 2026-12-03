import { lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { startupMeshBounds } from './mobile-startup-bounds.ts';

export function prepareSceneEntry(root: string, payload: Record<string, unknown>) {
  const file = join(root, 'build', 'scene-entry.json');
  function read() {
    const stat = lstatSync(file, { throwIfNoEntry: false });
    if (!stat) return undefined;
    if (!stat.isFile() || stat.size > 4096) throw Error('SCENE_ENTRY_FILE');
    return readFileSync(file, 'utf8');
  }
  const source = read();
  const bounds: Record<string, number[][]> = Object.create(null);
  if (source !== undefined) {
    const policy = JSON.parse(source);
    if (policy?.version !== 'scene-entry-region/1' || !Number.isFinite(policy.radiusMeters) ||
        policy.radiusMeters <= 0 || policy.radiusMeters > 10000 ||
        Object.keys(policy).some(key => key !== 'version' && key !== 'radiusMeters'))
      throw Error('SCENE_ENTRY_POLICY');
    payload.sceneEntry = { ...policy, bounds };
  }
  return {
    stagedMesh(path: string, staged: string) {
      if (source !== undefined && path.toLowerCase().endsWith('.glb') && !(path in bounds))
        bounds[path] = startupMeshBounds(readFileSync(staged));
    },
    recheck() {
      if (read() !== source) throw Error('BUILD_REVISION_CONFLICT: scene-entry.json');
    },
  };
}
