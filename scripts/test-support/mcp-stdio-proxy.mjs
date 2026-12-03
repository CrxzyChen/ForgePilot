import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';

// One-shot tests must keep the MCP client's stdin alive until responses arrive.
// Closing it while async preview is pending correctly cancels the server session.
const input = readFileSync(0, 'utf8');
const requests = input
  .split(/\r?\n/u)
  .filter((line) => line.trim())
  .map((line) => JSON.parse(line));
const key = (id) => `${typeof id}:${JSON.stringify(id)}`;
const pending = new Set(
  requests
    .filter((request) => request.id !== undefined)
    .map((request) => key(request.id)),
);
const child = spawn(process.execPath, process.argv.slice(2), {
  windowsHide: true,
  stdio: ['pipe', 'pipe', 'pipe'],
});
child.stderr.pipe(process.stderr);
const lines = createInterface({ input: child.stdout });
const timer = setTimeout(() => {
  child.kill();
  process.exitCode = 1;
}, 25000);
lines.on('line', (line) => {
  process.stdout.write(`${line}\n`);
  try {
    const response = JSON.parse(line);
    if (
      response.id !== undefined &&
      (response.result !== undefined || response.error !== undefined)
    )
      pending.delete(key(response.id));
    if (pending.size === 0) child.stdin.end();
  } catch {
    /* Forward diagnostics unchanged; they are not request receipts. */
  }
});
child.on('error', (error) => {
  clearTimeout(timer);
  console.error(error);
  process.exitCode = 1;
});
child.on('close', (code) => {
  clearTimeout(timer);
  process.exitCode = pending.size ? 1 : (code ?? 1);
});
child.stdin.on('error', (error) => {
  console.error(error);
  process.exitCode = 1;
});
child.stdin.write(input);
if (!pending.size) child.stdin.end();
