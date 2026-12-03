import { spawn } from 'node:child_process';
import { createWriteStream, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

// Inputs are supplied by the window-targeted computer-use API, not this runner.
const launch = JSON.parse(readFileSync(resolve(process.argv[2]!), 'utf8')) as {
  output: string;
  binary: string;
  args: string[];
};
const child = spawn(launch.binary, launch.args, {
  windowsHide: true,
  stdio: ['ignore', 'pipe', 'pipe'],
});
const stdout = createWriteStream(join(launch.output, 'stdout.txt'));
const stderr = createWriteStream(join(launch.output, 'stderr.txt'));
child.stdout.pipe(stdout);
child.stderr.pipe(stderr);
writeFileSync(
  join(launch.output, 'process.json'),
  JSON.stringify(
    {
      pid: child.pid,
      binary: launch.binary,
      inputSource: 'external window-targeted Windows SendInput',
    },
    null,
    2,
  ),
);
console.log(`Player pid=${child.pid}; ${launch.output}`);
const timer = setTimeout(() => child.kill(), 300_000);
child.once('error', (error) => {
  clearTimeout(timer);
  throw error;
});
child.once('close', (code, signal) => {
  clearTimeout(timer);
  writeFileSync(
    join(launch.output, 'exit.json'),
    JSON.stringify({ code, signal }),
  );
  console.log(JSON.stringify({ code, signal }));
  process.exitCode = code === 0 ? 0 : 1;
});
