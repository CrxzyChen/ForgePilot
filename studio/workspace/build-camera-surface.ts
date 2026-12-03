import { lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

function bounded(value: unknown, low: number, high: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= low && value <= high;
}

function validate(policy: Record<string, unknown>) {
  const fields = ['version', 'scene', 'cellMeters', 'firstRow', 'framingDistanceMeters',
    'clearanceMeters', 'maxLiftMeters', 'rows'];
  if (!policy || policy.version !== 'camera-surface-clearance/1' ||
      typeof policy.scene !== 'string' || !/^[a-zA-Z0-9_.:/-]{1,160}$/u.test(policy.scene) ||
      !bounded(policy.cellMeters, 0.125, 8) || !Number.isInteger(policy.firstRow) ||
      !bounded(policy.firstRow, -1_000_000, 1_000_000) ||
      !bounded(policy.framingDistanceMeters, 0.25, 24) ||
      !bounded(policy.clearanceMeters, 0.01, 2) || !bounded(policy.maxLiftMeters, 0.05, 12) ||
      !Array.isArray(policy.rows) || policy.rows.length < 2 || policy.rows.length > 8192 ||
      Object.keys(policy).some(key => !fields.includes(key))) throw Error('CAMERA_SURFACE_POLICY_INVALID');

  let count = 0, minCol = Infinity, maxCol = -Infinity;
  for (const row of policy.rows) {
    if (!Array.isArray(row) || row.length !== 3 || !Number.isInteger(row[0]) ||
        !bounded(row[0], -1_000_000, 1_000_000) || !Number.isInteger(row[1]) ||
        !bounded(row[1], -2_000_000, 2_000_000) || typeof row[2] !== 'string' ||
        row[2].length > 16384 || row[2].length % 2 || /[^0-9a-f]/u.test(row[2]))
      throw Error('CAMERA_SURFACE_POLICY_INVALID');
    const width = row[2].length / 2;
    if (width) {
      minCol = Math.min(minCol, row[0]);
      maxCol = Math.max(maxCol, row[0] + width - 1);
    }
    count += width;
  }
  if (count < 4 || count > 1_048_576 || minCol >= maxCol) throw Error('CAMERA_SURFACE_POLICY_INVALID');
}

export function prepareCameraSurface(root: string, payload: Record<string, unknown>) {
  const file = join(root, 'build', 'camera-surface.json');
  const read = () => {
    const stat = lstatSync(file, { throwIfNoEntry: false });
    if (!stat) return undefined;
    if (!stat.isFile() || stat.size > 3 * 1024 * 1024) throw Error('CAMERA_SURFACE_FILE');
    return readFileSync(file, 'utf8');
  };
  const source = read();
  if (source !== undefined) {
    const policy = JSON.parse(source);
    validate(policy);
    payload.cameraSurface = policy;
  }
  return () => {
    if (read() !== source) throw Error('BUILD_REVISION_CONFLICT: camera-surface.json');
  };
}
