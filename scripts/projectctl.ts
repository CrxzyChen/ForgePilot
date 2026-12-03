import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { runProjectDoctor } from '../studio/project/project-doctor.ts';
import { engineMcpDoctorOptions } from '../studio/electron/engine-mcp-launch.ts';
import { NativeSessionHost } from '../studio/workspace/session-host-service.ts';

const [command, projectPath, ...rest] = process.argv.slice(2);

if (command === 'native-run' && projectPath && rest.length <= 1) {
  const ticks = Number(rest[0] ?? 1);
  if (!Number.isSafeInteger(ticks) || ticks < 1 || ticks > 10_000) {
    console.error('native-run requires 1..10000 Ticks.');
    process.exit(2);
  }
  const filename =
    process.platform === 'win32' ? 'game-runtime.exe' : 'game-runtime';
  const host = ['bin', 'target/debug', 'target/release']
    .map((path) => resolve(path, filename))
    .find(existsSync);
  if (!host)
    throw new Error('Build native-runtime before running native projects.');
  const session = await NativeSessionHost.open(resolve(projectPath), host);
  try {
    while (session.tick < ticks) {
      const receipt = await session.advance(
        Array.from({ length: Math.min(8, ticks - session.tick) }, () => []),
      );
      if (receipt.failure) throw new Error(JSON.stringify(receipt.failure));
    }
    console.log(
      JSON.stringify({ ok: true, checkpoint: await session.checkpoint() }),
    );
  } finally {
    await session.close();
  }
  process.exit(0);
}

if (command !== 'doctor' || !projectPath || rest.length > 0) {
  console.error(
    'usage: npm run project -- doctor <project-directory> | native-run <project-directory> [ticks]',
  );
  process.exit(2);
}

const repository = resolve(process.cwd());
const installations = ['bin', 'target/debug', 'target/release'].map((directory) =>
  engineMcpDoctorOptions(repository, process.execPath, join(repository, directory)),
);
const doctor = installations.find(({ engineMcpPath }) => existsSync(engineMcpPath));
const report = runProjectDoctor(resolve(projectPath), doctor);
console.log(JSON.stringify(report, null, 2));
process.exit(report.ok ? 0 : 1);
