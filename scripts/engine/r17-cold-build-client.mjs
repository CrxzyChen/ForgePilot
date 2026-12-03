import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { appendFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { engineMcpLaunch } from '../../studio/electron/engine-mcp-launch.ts';

/** Cold-build actor: ordinary launch paths plus durable owned-process exit receipts. */
export function coldBuildClient(root, transcript, mode, prepared, profile, computeDirectory) {
  const launch = mode === 'packaged-mcp'
    ? { ...engineMcpLaunch(prepared.applicationRoot, prepared.runtimeExecutable, '', null), cwd: root }
    : { command: process.execPath, args: [resolve('studio/server/engine-mcp-server.ts'), '--project', root], cwd: root,
      env: { AIGAME_STUDIO_KERNEL_CLI: resolve('target/debug/kernelctl.exe'), AIGAME_STUDIO_WORLD_RUNTIME: resolve('target/debug/game-runtime.exe'),
        AIGAME_STUDIO_GAME_RUNTIME: resolve('target/debug/ai-game-player.exe'), AIGAME_STUDIO_UI_FONT: resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf') } };
  const launchedAt = performance.now(), launchUnixMs = Date.now();
  const child = spawn(launch.command, launch.args, { cwd: launch.cwd, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'],
    env: { ...process.env, ...launch.env, NODE_OPTIONS: '', NODE_PATH: '', AIGAME_STUDIO_THREAD_BINDING: '',
      AIGAME_STUDIO_ASSET_BROKER_URL: '', AIGAME_STUDIO_ASSET_BROKER_TOKEN: '', AIGAME_COMPUTE_SERVICE_DIRECTORY: computeDirectory } });
  writeFileSync(transcript, '');
  writeFileSync(transcript + '-launch.json', JSON.stringify({ mode, launch, pid: child.pid, launchedAt, launchUnixMs, timeoutMs: profile.observerRequestTimeoutMs }, null, 2) + '\n');
  let next = 0, pending, stderr = '', totalBytes = 0, forced = false, closeRecord;
  function fail(error) { if (pending) { clearTimeout(pending.timer); pending.reject(error); pending = undefined; } }
  function terminate() {
    if (child.exitCode !== null || forced) return;
    forced = true;
    const killer = spawn(join(process.env.SystemRoot, 'System32/taskkill.exe'), ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
    killer.on('error', fail);
  }
  child.on('error', fail); child.stdin.on('error', fail);
  child.stderr.on('data', b => { stderr = (stderr + b.toString()).slice(-65536); });
  const exited = new Promise(done => child.once('close', (code, signal) => { closeRecord={pid:child.pid,code,signal,forced,launchUnixMs,closeUnixMs:Date.now(),launchedAt,closedAt:performance.now(),totalBytes,stderrTail:stderr,identityScope:'Actual spawn handle and close event; not an OS birth timestamp.'};writeFileSync(transcript+'-exit.json',JSON.stringify(closeRecord,null,2)+'\n');fail(Error(`MCP exit ${code}: ${stderr}`));done(code); }));
  const lines = createInterface({ input: child.stdout });
  lines.on('line', line => {
    try {
      const reply = JSON.parse(line), receivedAt = performance.now(), bytes = Buffer.byteLength(line + '\n');
      totalBytes += bytes; assert(totalBytes <= profile.observerWireBytesPerProcess);
      appendFileSync(transcript, line + '\n');
      if (!pending || reply.id !== pending.id) return;
      const p = pending; pending = undefined; clearTimeout(p.timer);
      if (reply.error) p.reject(Error(JSON.stringify(reply.error)));
      else p.resolve({ reply, bytes, startedAt: p.startedAt, receivedAt, ms: receivedAt - p.startedAt, launchMs: receivedAt - launchedAt });
    } catch (error) { fail(error); terminate(); }
  });
  return {
    call(name, args) {
      assert(!pending && child.exitCode === null && !forced);
      const startedAt = performance.now(), id = ++next;
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => { fail(Error(`Observer timeout: ${name}`)); terminate(); }, profile.observerRequestTimeoutMs);
        pending = { id, startedAt, resolve, reject, timer };
        child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } }) + '\n');
      });
    },
    async close() {
      child.stdin.end(); const timer = setTimeout(terminate, 10000);
      try { assert.equal(await exited, 0, stderr); assert.equal(forced, false); }
      finally { clearTimeout(timer); lines.close(); }
      return closeRecord;
    },
  };
}
