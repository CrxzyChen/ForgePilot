import assert from 'node:assert/strict';
import test from 'node:test';
import { parseRestrictedRequest, parseRestrictedReport } from '../../../studio/compiler/restricted-platform.ts';
const request = { version: 'restricted-platform-request/1', kind: 'console', port: 'test-target', mode: 'interactive' };
const host = { os: 'windows', arch: 'x86_64' };
const report = () => ({ version: 'restricted-platform-report/1', request: { ...request }, compiledHost: { ...host },
  admission: 'REJECTED', reason: 'RESTRICTED_PORT_NOT_IMPLEMENTED', runtimeCreated: false,
  prerequisites: { port: 'NOT_IMPLEMENTED', sdkLicense: 'NOT_PROVIDED', toolchain: 'NOT_PROVIDED', device: 'NOT_PROVIDED' },
  qualification: { ordinary: 'NOT_RUN', performance: 'NOT_QUALIFIED', devices: 'NOT_QUALIFIED', certification: 'NOT_RUN', distribution: 'NOT_RUN' } });

test('request schema is exact and both modes are independent of availability', () => {
  for (const kind of ['console', 'embedded']) for (const mode of ['interactive', 'headless'])
    assert.deepEqual(parseRestrictedRequest({ ...request, kind, mode }), { ...request, kind, mode });
  for (const field of ['sdk', 'license', 'command', 'library', 'environment', 'supported'])
    assert.throws(() => parseRestrictedRequest({ ...request, [field]: true }), /preflight contract rejected/);
  for (const field of Object.keys(request)) { const bad = { ...request }; delete bad[field]; assert.throws(() => parseRestrictedRequest(bad)); }
  for (const value of [null, [], true, 'console', { ...request, version: 'restricted-platform-request/2' }, { ...request, kind: 'desktop' }, { ...request, mode: 'fallback' }])
    assert.throws(() => parseRestrictedRequest(value));
});
test('port IDs cannot smuggle paths or exceed capacity', () => {
  assert.equal(parseRestrictedRequest({ ...request, port: 'a'.repeat(64) }).port.length, 64);
  for (const port of ['', 'a'.repeat(65), '../sdk', 'C:/sdk', 'a/b', 'a\\b', '设备', 'Name', 'a\n', 'a\0'])
    assert.throws(() => parseRestrictedRequest({ ...request, port }));
});
test('report identity and exact fields are required', () => {
  assert.deepEqual(parseRestrictedReport(report(), request, host), report());
  for (const field of Object.keys(report())) { const bad = report(); delete bad[field]; assert.throws(() => parseRestrictedReport(bad, request, host)); }
  for (const patch of [{ version: 'restricted-platform-report/2' }, { added: true }, { request: { ...request, port: 'other' } },
    { request: { ...request, mode: 'headless' } }, { compiledHost: { ...host, arch: 'aarch64' } }, { compiledHost: { ...host, vendor: 'fake' } }])
    assert.throws(() => parseRestrictedReport({ ...report(), ...patch }, request, host));
});
test('unavailable ports cannot claim implementation or target qualification', () => {
  for (const patch of [{ admission: 'ACCEPTED' }, { reason: 'READY' }, { runtimeCreated: true }])
    assert.throws(() => parseRestrictedReport({ ...report(), ...patch }, request, host));
  for (const group of ['prerequisites', 'qualification']) for (const key of Object.keys(report()[group])) {
    const bad = report(); bad[group][key] = 'PASS'; assert.throws(() => parseRestrictedReport(bad, request, host));
  }
  for (const group of ['prerequisites', 'qualification']) {
    const bad = report(); bad[group].certificate = 'fake'; assert.throws(() => parseRestrictedReport(bad, request, host));
  }
});
test('returned values cannot share caller-owned state', () => {
  const raw = report(), result = parseRestrictedReport(raw, request, host);
  raw.request.port = 'modified'; raw.qualification.ordinary = 'PASS'; raw.compiledHost.os = 'modified';
  assert.equal(result.request.port, 'test-target'); assert.equal(result.qualification.ordinary, 'NOT_RUN'); assert.equal(result.compiledHost.os, host.os);
});
