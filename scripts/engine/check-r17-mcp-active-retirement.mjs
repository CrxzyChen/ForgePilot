import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { appendFileSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';
import { engineMcpLaunch } from '../../studio/electron/engine-mcp-launch.ts';
import { persistRuntimeTestReport } from '../../studio/workspace/runtime-test-reports.ts';
import { workspaceFingerprint } from '../../studio/workspace/workspace-fingerprint.ts';
import { hashFile, readJson, runEngineGate } from './evidence.ts';
const preparedPath = resolve(process.argv[2]), out = resolve(process.argv[3]);
const prepared = readJson(preparedPath), profilePath = 'docs/testing/R17-MCP-ACTIVE-RETIREMENT-v1.json', profile = readJson(profilePath);
for (const [p, h] of Object.entries({ ...prepared.sources, ...prepared.copied, ...prepared.hashes })) assert.equal(hashFile(p), h, p);
const seed = readJson(profile.fixture).presets.find(p => p.preset === '2d');
for (const [p, h] of Object.entries(seed.sourceHashes)) assert.equal(hashFile(join(seed.root, p)), h);
const observer = resolve('scripts/engine/r17-active-native-observer.mjs'), eventsPath = join(out, 'process-events.jsonl'); writeFileSync(eventsPath, '');
const event = value => appendFileSync(eventsPath, JSON.stringify({ ...value, unixMs: Date.now() }) + '\n');
const delay = ms => new Promise(r => setTimeout(r, ms));
const readEvents = p => existsSync(p) ? readFileSync(p, 'utf8').trim().split(/\r?\n/).filter(Boolean).flatMap(line => { try { return [JSON.parse(line)]; } catch { return []; } }) : [];
const roots = profile.cases.map((id, i) => {
  const root = join(out, `project-${i}`); cpSync(seed.root, root, { recursive: true }); mkdirSync(join(root, 'tests'), { recursive: true });
  const definition = ticks => ({ version: 'native-project-test/1', seed: 1701, ticks, inputs: [], assertions: [{ id: 'assert:root', tick: ticks, target: { objectId: 'fixture:root' }, operator: 'exists' }] });
  writeFileSync(join(root, 'tests/active.test.json'), JSON.stringify(definition(profile.ticks)));
  writeFileSync(join(root, 'tests/recovery.test.json'), JSON.stringify(definition(1)));
  const path = 'tests/output.test.json', data = { status: 'completed', diagnostics: [], text: '' };
  data.text = 'x'.repeat(2097152 - Buffer.byteLength(JSON.stringify({ testRunId: 'test-run:' + '0'.repeat(24), path, result: data })));
  return { id, root, report: persistRuntimeTestReport(root, path, data) };
});
const commands = createInterface({ input: process.stdin }); let run, stop;
const running = new Promise(r => { run = r; }), stopping = new Promise(r => { stop = r; });
commands.on('line', line => { const message = JSON.parse(line); if (message.command === 'run') run(); if (message.command === 'stop') stop(); });
console.log(JSON.stringify({ phase: 'observer-actor-ready' })); await running;
const cases = roots.map(({ id, root, report }, index) => ({ id, async run() {
  const before = workspaceFingerprint(root), reportHash = hashFile(report.reportPath);
  const nativeEventsPath = join(out, id + '-native.jsonl'), wirePath = join(out, id + '-wire.jsonl'); writeFileSync(wirePath, '');
  const config = engineMcpLaunch(prepared.applicationRoot, prepared.runtimeExecutable, '', null), beforeUnixMs = Date.now();
  const child = spawn(config.command, config.args, { cwd: root, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env: {
    ...process.env, ...config.env, NODE_OPTIONS: `--import=${pathToFileURL(observer).href}`, NODE_PATH: '', R17_ACTIVE_OBSERVER: nativeEventsPath,
    AIGAME_STUDIO_ASSET_BROKER_URL: '', AIGAME_STUDIO_ASSET_BROKER_TOKEN: '',
  } });
  event({ kind: 'mcp-spawn', label: id, pid: child.pid, beforeUnixMs, afterUnixMs: Date.now() });
  const replies = new Map(), waiters = new Map(); let stderr = '', killed = false;
  const lines = createInterface({ input: child.stdout });
  lines.on('line', line => { appendFileSync(wirePath, line + '\n'); const value = JSON.parse(line); replies.set(value.id, value); waiters.get(value.id)?.(value); waiters.delete(value.id); });
  child.stderr.on('data', b => { stderr += b.toString(); }); child.stdin.on('error', () => {});
  const exited = new Promise(r => child.once('exit', (code, signal) => { event({ kind: 'mcp-exit', label: id, pid: child.pid, code, signal }); r({ code, signal }); }));
  const closed = new Promise(r => child.once('close', code => r(code)));
  const kill = () => { if (child.exitCode !== null || killed) return; killed = true; spawn(join(process.env.SystemRoot, 'System32/taskkill.exe'), ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }); };
  const timer = setTimeout(kill, profile.limits.caseMs);
  const send = value => child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...value }) + '\n');
  const call = (id, method, params) => { const result = new Promise(r => waiters.set(id, r)); send({ id, method, params }); return result; };
  try {
    assert.deepEqual((await call(1, 'ping')).result, {});
    send({ id: 2, method: 'tools/call', params: { name: 'test.run', arguments: { path: 'tests/active.test.json' } } });
    const deadline = Date.now() + profile.limits.startMs;
    while (!readEvents(nativeEventsPath).some(e => e.event === 'advance' && e.expectedTick >= 1)) {
      assert(Date.now() < deadline, 'No real native advance observed'); assert(!replies.has(2), JSON.stringify(replies.get(2))); assert.equal(child.exitCode, null); await delay(10);
    }
    await delay(300);
    assert(!replies.has(2), 'Test completed before failure trigger');
    const beforeTrigger = readEvents(nativeEventsPath), original = beforeTrigger.find(e => e.event === 'native-spawn');
    assert(original); assert(!beforeTrigger.some(e => e.event === 'native-close' && e.pid === original.pid));
    event({ kind: 'active-trigger', label: id, nativePid: original.pid, lastExpectedTick: beforeTrigger.filter(e => e.event === 'advance').at(-1).expectedTick });
    const triggerAt = Date.now();
    if (index === 0) {
      send({ method: 'notifications/cancelled', params: { requestId: 2 } });
      const deadline = Date.now() + profile.limits.retirementMs;
      while (!readEvents(nativeEventsPath).some(e => e.event === 'native-close' && e.pid === original.pid)) { assert(Date.now() < deadline); await delay(10); }
      await delay(100);
      const recovery = await call(3, 'tools/call', { name: 'test.run', arguments: { path: 'tests/recovery.test.json' } });
      assert.equal(recovery.result.isError, false, JSON.stringify(recovery)); assert.equal(recovery.result.structuredContent.passed, true);
      assert(!replies.has(2), 'Cancelled test returned a result'); child.stdin.end();
    } else if (index === 1) child.stdin.end();
    else {
      lines.pause(); child.stdout.pause();
      for (let i = 0; i < 8; i++) send({ id: i + 10, method: 'tools/call', params: { name: 'test.result', arguments: { id: report.testRunId, section: 'all' } } });
    }
    const exit = await exited;
    if (index === 2) { lines.close(); child.stdout.removeAllListeners('data'); child.stdout.resume(); }
    await closed;
    const nativeEvents = readEvents(nativeEventsPath);
    const reports = readdirSync(join(root, '.aigame/local/test-results')).map(f => readJson(join(root, '.aigame/local/test-results', f)));
    const observation = { ...exit, stderr, killed, triggerAt, triggerExpectedTick: beforeTrigger.filter(e => e.event === 'advance').at(-1).expectedTick,
      nativePid: original.pid, nativeClosed: nativeEvents.some(e => e.event === 'native-close' && e.pid === original.pid), nativeEvents,
      replyIds: [...replies.keys()], reports: reports.map(r => ({ path: r.path, status: r.result.status, tick: r.result.tick })),
      sourceUnchanged: workspaceFingerprint(root) === before, reportUnchanged: hashFile(report.reportPath) === reportHash,
      stdoutReadOnlyAfterExit: index === 2, activeMutationQualification: 'NOT_RUN', cancellationPerformanceQualification: 'NOT_RUN' };
    writeFileSync(join(out, id + '.json'), JSON.stringify(observation, null, 2));
    assert.equal(killed, false); assert.equal(exit.code, index === 2 ? 1 : 0); assert.equal(exit.signal, null);
    assert(observation.nativeClosed); assert(observation.sourceUnchanged && observation.reportUnchanged);
    assert(!reports.some(r => r.path === 'tests/active.test.json'), 'Cancelled test persisted a report');
    assert(!nativeEvents.some(e => e.event === 'observer-error'));
    if (index === 2) { const diagnostics = stderr.trim().split(/\r?\n/).map(line => JSON.parse(line)); assert.equal(diagnostics.length, 1); assert.equal(diagnostics[0].code, 'MCP_OUTPUT_BACKPRESSURE'); assert.equal(diagnostics[0].operationStatus, 'MAY_HAVE_COMPLETED'); }
    return observation;
  } finally { clearTimeout(timer); kill(); }
} }));
const result = await runEngineGate('R17', 'r17-studio-ai-delivery/1', 'P88-02-mcp-active-retirement', 'ACTUAL_PRIVATE_ACTIVE_NATIVE_RETIREMENT', cases,
  [process.argv[1], observer, profilePath, profile.fixture, preparedPath, ...Object.keys(prepared.sources), ...Object.keys(prepared.hashes), ...roots.flatMap(f => [f.report.reportPath, join(f.root, 'tests/active.test.json'), join(f.root, 'tests/recovery.test.json'), ...Object.keys(seed.sourceHashes).map(p => join(f.root, p))])]);
console.log(JSON.stringify({ phase: 'observer-actor-done', exitCode: result.report.status === 'PASS' ? 0 : 1, receipt: join(result.output, 'result.json') })); await stopping; commands.close();
