import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { appendFileSync, writeFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { createInterface } from 'node:readline';
import { engineMcpLaunch } from '../../studio/electron/engine-mcp-launch.ts';

/** Private observation adapter; the launch contract itself is production code. */
export function launcherSpec(root, host) {
  assert(isAbsolute(root) && isAbsolute(host.applicationRoot) && isAbsolute(host.runtimeExecutable));
  const config = engineMcpLaunch(host.applicationRoot, host.runtimeExecutable, '', null);
  return { ...config, cwd: root };
}

export function envelopeClient(root, transcript, host) {
  const launch = launcherSpec(root, host);
  const child = spawn(launch.command, launch.args, {
    cwd: launch.cwd,
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'pipe'],
    env: {
      ...process.env,
      ...host.env,
      ...launch.env,
      NODE_OPTIONS: '',
      NODE_PATH: '',
      AIGAME_STUDIO_ASSET_BROKER_URL: '',
      AIGAME_STUDIO_ASSET_BROKER_TOKEN: '',
    },
  });
  // Only the explicit production launch fields are recorded, never inherited env.
  writeFileSync(transcript + '-launch.json', JSON.stringify({
    identity: 'r17-native-launcher-process/1', ...launch,
    launcherPid: child.pid ?? null, runtimeEntry: 'ELECTRON_RUN_AS_NODE supplied by Rust',
  }, null, 2) + '\n');
  let stderr = '', totalBytes = 0, terminating = false;
  const pending = new Map();
  const fail = (error) => {
    for (const p of pending.values()) { clearTimeout(p.timer); p.reject(error); }
    pending.clear();
  };
  const terminateOwnedTree = () => {
    if (terminating || child.exitCode !== null || !child.pid) return;
    terminating = true;
    // The Rust launcher waits for a child. Killing only the launcher can orphan
    // that child; this observer's emergency path targets this exact owned tree.
    const cleanup = spawn(join(process.env.SystemRoot, 'System32', 'taskkill.exe'),
      ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
    cleanup.on('error', (error) => fail(error));
  };
  child.on('error', fail);
  child.stdin.on('error', fail);
  child.stderr.on('data', (b) => { stderr = (stderr + b.toString()).slice(-65536); });
  const exited = new Promise((done) => child.once('close', (code) => {
    fail(Error(`MCP launcher exit ${code}: ${stderr}`)); done(code);
  }));
  const lines = createInterface({ input: child.stdout });
  lines.on('line', (line) => {
    try {
      const bytes = Buffer.byteLength(line + '\n'); totalBytes += bytes;
      assert(totalBytes <= 32 * 1024 * 1024, 'observer wire budget');
      appendFileSync(transcript, line + '\n');
      const reply = JSON.parse(line);
      const key = reply.id === null && reply.error && pending.size === 1 ? pending.keys().next().value : reply.id;
      const p = pending.get(key); if (!p) return;
      clearTimeout(p.timer); pending.delete(key);
      if (reply.error) p.reject(Error(JSON.stringify(reply.error)));
      else p.resolve({ bytes, result: reply.result });
    } catch (error) { fail(error); terminateOwnedTree(); }
  });
  return {
    call(name, args, id) {
      assert(child.exitCode === null && !terminating);
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.delete(id); reject(Error(`Timeout: ${name}`)); terminateOwnedTree();
        }, 30000);
        pending.set(id, { resolve, reject, timer });
        child.stdin.write(JSON.stringify({jsonrpc:'2.0', id, method:'tools/call', params:{name, arguments:args}}) + '\n');
      });
    },
    async close() {
      child.stdin.end();
      const timer = setTimeout(terminateOwnedTree, 5000);
      try { assert.equal(await exited, 0, stderr); assert.equal(terminating, false, 'Forced termination is not normal close'); }
      finally { clearTimeout(timer); lines.close(); }
    },
  };
}
