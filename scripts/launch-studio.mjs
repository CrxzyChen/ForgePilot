import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import electron from 'electron';
import { resolveBuildEnvironment } from './msvc-environment.mjs';

const environment = resolveBuildEnvironment();
if (!environment)
  throw Error('Studio launcher requires the installed C++ build tools.');
function run(command, args, env) {
  return new Promise((yes, no) => {
    const child = spawn(command, args, {
      env,
      stdio: 'inherit',
      windowsHide: true,
    });
    child.once('error', no);
    child.once('exit', (code, signal) => yes(code ?? (signal ? 1 : 0)));
  });
}
const built = await run(
  'cargo',
  ['build', '--offline', '--locked', '-p', 'studio-launcher'],
  environment,
);
if (built !== 0) process.exit(built);
const launcher = resolve(
  'target/debug',
  process.platform === 'win32' ? 'studio-launcher.exe' : 'studio-launcher',
);
process.exitCode = await run(
  launcher,
  [
    '--development',
    electron,
    resolve('dist/electron/main/main.js'),
    ...process.argv.slice(2),
  ],
  process.env,
);
