import './workspace-environment.mjs';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { sourceWorkspace } from '../studio/workspace/workspace-storage.mjs';

const [tool, ...args] = process.argv.slice(2);
const packages = { vinext: 'vinext', tsc: 'typescript', oxlint: 'oxlint' };
let command = tool;
if (Object.hasOwn(packages, tool)) {
  const root = join(sourceWorkspace, 'node_modules', packages[tool]);
  const { bin } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  args.unshift(join(root, typeof bin === 'string' ? bin : bin[tool]));
  command = process.execPath;
} else if (tool === 'node') {
  command = process.execPath;
} else if (!['cargo', 'python', 'python3', 'powershell.exe', 'pwsh'].includes(tool)) {
  throw Error('Unknown workspace tool: ' + tool);
}
const result = spawnSync(command, args, { stdio: 'inherit', windowsHide: true });
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
