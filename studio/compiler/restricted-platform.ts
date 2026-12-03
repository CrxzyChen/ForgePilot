import type { RestrictedPlatformRequest, RestrictedPlatformReport } from '../contracts/restricted-platform.ts';
import { ProjectError } from '../contracts/project.ts';

const exact = (value: unknown, fields: string[]): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value) &&
  Object.keys(value).length === fields.length && fields.every(k => Object.hasOwn(value, k));
const fail = (code: string): never => { throw new ProjectError(code, 'Restricted platform preflight contract rejected.'); };

export function parseRestrictedRequest(value: unknown): RestrictedPlatformRequest {
  if (!exact(value, ['version', 'kind', 'port', 'mode'])) return fail('RESTRICTED_PLATFORM_REQUEST');
  if (value.version !== 'restricted-platform-request/1') return fail('RESTRICTED_PLATFORM_VERSION');
  if ((value.kind !== 'console' && value.kind !== 'embedded') ||
      (value.mode !== 'interactive' && value.mode !== 'headless')) return fail('RESTRICTED_PLATFORM_REQUEST');
  // Strict end-of-input: `$` would also accept a final newline in JavaScript.
  if (typeof value.port !== 'string' || !/^[a-z][a-z0-9.-]{0,63}(?![\s\S])/u.test(value.port)) return fail('RESTRICTED_PLATFORM_PORT');
  return { version: value.version, kind: value.kind, port: value.port, mode: value.mode };
}

export function parseRestrictedReport(value: unknown, expected: RestrictedPlatformRequest,
  host: { os: string; arch: string }): RestrictedPlatformReport {
  if (!exact(value, ['version', 'request', 'compiledHost', 'admission', 'reason', 'prerequisites', 'qualification', 'runtimeCreated']) ||
      value.version !== 'restricted-platform-report/1') return fail('RESTRICTED_PLATFORM_REPORT');
  const request = parseRestrictedRequest(value.request);
  if (JSON.stringify(request) !== JSON.stringify(parseRestrictedRequest(expected))) return fail('RESTRICTED_PLATFORM_IDENTITY');
  if (!exact(value.compiledHost, ['os', 'arch']) || value.compiledHost.os !== host.os || value.compiledHost.arch !== host.arch)
    return fail('RESTRICTED_PLATFORM_HOST');
  if (value.admission !== 'REJECTED' || value.reason !== 'RESTRICTED_PORT_NOT_IMPLEMENTED' || value.runtimeCreated !== false)
    return fail('RESTRICTED_PLATFORM_SUPPORT_CLAIM');
  const prerequisites = value.prerequisites, qualification = value.qualification;
  if (!exact(prerequisites, ['port', 'sdkLicense', 'toolchain', 'device']) || prerequisites.port !== 'NOT_IMPLEMENTED' ||
      ['sdkLicense', 'toolchain', 'device'].some(k => prerequisites[k] !== 'NOT_PROVIDED')) return fail('RESTRICTED_PLATFORM_PREREQUISITES');
  if (!exact(qualification, ['ordinary', 'performance', 'devices', 'certification', 'distribution']) ||
      ['ordinary', 'certification', 'distribution'].some(k => qualification[k] !== 'NOT_RUN') ||
      ['performance', 'devices'].some(k => qualification[k] !== 'NOT_QUALIFIED')) return fail('RESTRICTED_PLATFORM_QUALIFICATION');
  // Return a new owned DTO, never retain caller-owned nested objects.
  return { version: 'restricted-platform-report/1', request, compiledHost: { ...host }, admission: 'REJECTED',
    reason: 'RESTRICTED_PORT_NOT_IMPLEMENTED', prerequisites: { port: 'NOT_IMPLEMENTED', sdkLicense: 'NOT_PROVIDED', toolchain: 'NOT_PROVIDED', device: 'NOT_PROVIDED' },
    qualification: { ordinary: 'NOT_RUN', performance: 'NOT_QUALIFIED', devices: 'NOT_QUALIFIED', certification: 'NOT_RUN', distribution: 'NOT_RUN' }, runtimeCreated: false };
}
