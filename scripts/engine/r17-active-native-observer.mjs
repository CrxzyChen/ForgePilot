import cp from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { basename } from 'node:path';
import { syncBuiltinESMExports } from 'node:module';
const path = process.env.R17_ACTIVE_OBSERVER;
if (!path) throw Error('Missing active native observer destination');
const record = value => appendFileSync(path, JSON.stringify({ ...value, unixMs: Date.now(), ownerPid: process.pid }) + '\n');
const spawn = cp.spawn;
cp.spawn = function (...args) {
  const child = spawn.apply(this, args);
  if (basename(String(args[0])).toLowerCase() === 'game-runtime.exe') {
    record({ event: 'native-spawn', pid: child.pid });
    const write = child.stdin.write.bind(child.stdin);
    child.stdin.write = function (...values) {
      try {
        const data = JSON.parse(String(values[0])).command;
        if (data.op === 'advance') record({ event: 'advance', pid: child.pid, expectedTick: data.request.expected_tick, ticks: data.request.ticks });
      } catch (error) { record({ event: 'observer-error', error: String(error) }); }
      return write(...values);
    };
    child.once('close', (code, signal) => record({ event: 'native-close', pid: child.pid, code, signal }));
  }
  return child;
};
syncBuiltinESMExports();
