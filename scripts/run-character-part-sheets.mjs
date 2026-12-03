import { spawn } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import { resolve, join } from 'node:path';
const repair = process.argv.includes('--repair-study');
const root = resolve(
  repair
    ? 'output/imagegen/white-dress-workflow-v4'
    : 'output/imagegen/white-dress-workflow-v3',
);
const plan = JSON.parse(
  readFileSync(join(root, repair ? 'repairs.json' : 'plan.json'), 'utf8'),
);
if (!repair && !existsSync(join(root, 'assembly.png')))
  throw Error('Assembly reference must be reviewed first');
const electron = resolve('node_modules/electron/dist/electron.exe');
const bridge = resolve(
  repair
    ? 'work/image25-probe/design-repair-bridge.cjs'
    : 'work/image25-probe/design-bridge.cjs',
);
const pending = (repair ? plan.jobs : plan.parts).filter(
  (p) => !existsSync(join(root, `${p.id}.png`)),
);
let failed = 0;
async function worker() {
  while (pending.length) {
    const part = pending.shift();
    console.log(JSON.stringify({ part: part.id, status: 'starting' }));
    const code = await new Promise((accept) => {
      const child = spawn(
        electron,
        [
          bridge,
          `--stage=${part.id}`,
          repair ? '--repair-study' : '--workflow-study',
        ],
        { shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] },
      );
      child.stdout.on('data', (data) => process.stdout.write(data));
      child.stderr.on('data', (data) => process.stderr.write(data));
      child.on('error', () => accept(1));
      child.on('close', (code) => accept(code ?? 1));
    });
    if (code !== 0) failed++;
    console.log(
      JSON.stringify({
        part: part.id,
        status: code === 0 ? 'generated' : 'failed',
      }),
    );
  }
}
await Promise.all(Array.from({ length: 4 }, () => worker()));
process.exitCode = failed ? 1 : 0;
console.log(JSON.stringify({ status: 'finished', failed }));
