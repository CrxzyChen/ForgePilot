/** Cold host composition: fixed trusted executable, one bounded query, no package. */
import { spawnSync } from 'node:child_process';
import { desktopTarget } from '../contracts/desktop-target.ts';
import { RESTRICTED_REQUEST_BYTES } from '../contracts/restricted-platform.ts';
import { ProjectError } from '../contracts/project.ts';
import { parseRestrictedRequest, parseRestrictedReport } from '../compiler/restricted-platform.ts';

export function preflightRestrictedPlatform(executable: string, value: unknown) {
  const request = parseRestrictedRequest(value);
  const text = JSON.stringify(request);
  if (Buffer.byteLength(text) > RESTRICTED_REQUEST_BYTES) throw new ProjectError('RESTRICTED_PLATFORM_REQUEST_CAPACITY', 'Restricted request exceeds 4 KiB.');
  const result = spawnSync(executable, ['--restricted-platform-preflight', text], {
    encoding: 'utf8', timeout: 5000, maxBuffer: 64 * 1024, windowsHide: true,
  });
  if (result.error || result.status !== 0 || result.signal) throw new ProjectError('RESTRICTED_PLATFORM_PROBE_FAILED', 'Trusted Player preflight did not complete.');
  let report: unknown;
  try { report = JSON.parse(result.stdout); } catch { throw new ProjectError('RESTRICTED_PLATFORM_REPORT', 'Trusted Player returned an invalid report.'); }
  const target = desktopTarget(process.platform, process.arch), split = target.indexOf('-');
  return parseRestrictedReport(report, request, { os: target.slice(0, split), arch: target.slice(split + 1) });
}

export function rejectRestrictedBuild(executable: string, value: unknown): never {
  const report = preflightRestrictedPlatform(executable, value);
  throw new ProjectError('RESTRICTED_PLATFORM_UNAVAILABLE', 'No implemented and qualified restricted target is installed; no desktop fallback was built.', { report });
}
