import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';

export async function openRowCapture(win, birth, script) {
  const hwnd = win.getNativeWindowHandle().readBigUInt64LE().toString();
  const child = spawn('python', ['-X', 'utf8', script, hwnd, String(process.pid), birth], {
    windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'],
  });
  let pending, serial = 0, ended = false, stderr = '';
  const rows = [];
  const lines = createInterface({ input: child.stdout });
  const fail = error => { if (pending) { clearTimeout(pending.timer); pending.reject(error); pending = undefined; } };
  const next = () => new Promise((resolve, reject) => {
    assert(!pending && !ended, 'Observer unavailable or concurrent request');
    const timer = setTimeout(() => { fail(Error('ROW_CAPTURE_TIMEOUT')); child.kill(); }, 15000);
    pending = { resolve, reject, timer };
  });
  const ready = next();
  lines.on('line', line => {
    try { assert(line.length <= 262144 && pending); const result = JSON.parse(line); const waiter = pending;
      pending = undefined; clearTimeout(waiter.timer); waiter.resolve(result);
    } catch (error) { fail(error); child.kill(); }
  });
  child.stderr.on('data', value => { stderr += value; if (stderr.length > 65536) { fail(Error('OBSERVER_STDERR_LIMIT')); child.kill(); } });
  const exit = new Promise(resolve => child.on('close', code => { ended = true; fail(Error('Observer exited: ' + code + ' ' + stderr)); resolve(code); }));
  child.on('error', fail);
  const identity = await ready;
  assert.equal(identity.ready, true); assert.equal(identity.birth, birth); assert.equal(identity.pid, process.pid); assert.equal(identity.hwnd, hwnd);
  return {
    pid: child.pid, identity, rows,
    async capture(rect) {
      const id = ++serial, response = next(); child.stdin.write(JSON.stringify({ id, rect }) + '\n');
      const result = await response; assert.equal(result.id, id); assert.deepEqual(result.rect, rect);
      const png = Buffer.from(result.png, 'base64'); delete result.png; rows.push(result); assert(rows.length <= 10000);
      return png;
    },
    async close() {
      child.stdin.end(); const timer = setTimeout(() => child.kill(), 5000);
      const code = await exit.finally(() => clearTimeout(timer)); lines.close(); assert.equal(code, 0, stderr);
      return { exit: code, captures: rows.length, identity, observerPid: child.pid, stderr };
    },
  };
}
