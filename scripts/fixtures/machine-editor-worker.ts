import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { StudioCommandRegistry } from '../../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../../studio/workspace/changesets/index.ts';
async function request(line: string) {
  const { root, kind, args } = JSON.parse(line);
  const registry = new StudioCommandRegistry({
    projectRoot: root,
    kernelCliPath: resolve('target/debug/kernelctl.exe'),
  });
  const changes = new StudioChangeSetService({
    projectRoot: root,
    kernelCliPath: resolve('target/debug/kernelctl.exe'),
    registry,
  });
  try {
    let value;
    if (kind === 'readText') value = registry.readText(args[0]);
    else if (kind === 'animationQuery')
      value = await registry.executeAsync(args[0].command, args[0].input);
    else if (kind === 'execute') value = registry.execute(args[0], args[1]);
    else if (kind === 'propose') value = await changes.propose(args[0]);
    else if (kind === 'approve') value = changes.approve(args[0], args[1]);
    else if (kind === 'apply') value = changes.apply(args[0]);
    else if (kind === 'reject') value = changes.reject(args[0]);
    else if (kind === 'rollback') value = changes.rollback(args[0]);
    else if (kind === 'list') value = changes.list();
    else if (kind === 'proposeRollback')
      value = await changes.proposeRollback(args[0]);
    else throw Error('Unknown UI test bridge operation');
    return { ok: true, value };
  } catch (error) {
    return { ok: false, error: { message: String(error) } };
  }
}
if (process.argv.includes('--stream')) {
  for await (const line of createInterface({ input: process.stdin })) {
    process.stdout.write(JSON.stringify(await request(line)) + '\n');
  }
} else {
  process.stdout.write(JSON.stringify(await request(readFileSync(0, 'utf8'))));
}
