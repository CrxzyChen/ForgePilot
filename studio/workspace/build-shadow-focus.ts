import { lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export function prepareShadowFocus(root: string, payload: Record<string, unknown>) {
  const file = join(root, 'build', 'shadow-focus.json');
  function read() {
    const stat = lstatSync(file, { throwIfNoEntry: false });
    if (!stat) return undefined;
    if (!stat.isFile() || stat.size > 4096) throw Error('SHADOW_FOCUS_FILE');
    return readFileSync(file, 'utf8');
  }
  const source = read();
  if (source !== undefined) {
    const policy = JSON.parse(source);
    const extended = policy?.version === 'camera-shadow-focus/2';
    const fields = ['version', 'light', 'aheadMeters'];
    if (extended) {
      fields.push('wideRadiusMeters', 'edgeFadeMeters');
      if (!Number.isFinite(policy.wideRadiusMeters) || policy.wideRadiusMeters < 0.001 ||
          policy.wideRadiusMeters > 100000 || !Number.isFinite(policy.edgeFadeMeters) ||
          policy.edgeFadeMeters <= 0 || policy.edgeFadeMeters >= policy.wideRadiusMeters)
        throw Error('SHADOW_FOCUS_POLICY: invalid shadow range');
    }
    if ((!extended && policy?.version !== 'camera-shadow-focus/1') ||
        typeof policy.light !== 'string' || !/^[a-zA-Z0-9_.:-]{1,160}$/.test(policy.light) ||
        !Number.isFinite(policy.aheadMeters) || policy.aheadMeters < 0 || policy.aheadMeters > 1000 ||
        Object.keys(policy).some(key => !fields.includes(key)))
      throw Error('SHADOW_FOCUS_POLICY');
    payload.shadowFocus = policy;
  }
  return () => {
    if (read() !== source) throw Error('BUILD_REVISION_CONFLICT: shadow-focus.json');
  };
}
